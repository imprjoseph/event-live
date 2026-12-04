"use server";

import { hasOnsiteCheckin } from "@/lib/modules";
import { revalidatePath } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { drawResults, eventState, prizes } from "@/db/schema";
import { audit } from "@/lib/audit";
import { requireEventRole } from "@/lib/auth";
import { ApiError, clientIp } from "@/lib/http";
import { publish } from "@/lib/realtime";
import { getEventById } from "@/server/events";
import { getPrize, promoteBackup, revokeResult, runDraw } from "@/server/draw";
import type { FormState } from "./actions";

const prizeSchema = z.object({
  name: z.string().trim().min(1, "請輸入獎項名稱").max(40, "獎項名稱最多 40 字"),
  emoji: z.string().trim().min(1).max(8).default("🎁"),
  quantity: z.coerce.number().int().min(1, "名額至少 1").max(1000, "名額最多 1000"),
  pool: z.enum(["all", "verified", "stamps"]),
  animation: z.enum(["box", "balls", "slot"]),
  allowRepeatWinner: z.literal("on").optional(),
  sort: z.coerce.number().int().min(0).max(999).default(0),
});

function fail(e: unknown): FormState {
  if (e instanceof ApiError) return { error: e.message };
  if (e instanceof z.ZodError) return { error: e.issues[0]?.message ?? "輸入格式錯誤" };
  console.error(e);
  return { error: "系統忙碌中，請稍後再試" };
}

const actor = (a: { id: string; name: string }) => ({ type: "admin" as const, id: a.id, name: a.name });
const refresh = (eventId: string) => {
  revalidatePath(`/admin/events/${eventId}/draw`);
  revalidatePath(`/admin/events/${eventId}`);
};

async function loadEvent(eventId: string) {
  const event = await getEventById(eventId);
  if (!event) throw new ApiError(404, "not_found", "找不到活動");
  if (!event.modules.draw) throw new ApiError(400, "draw_disabled", "此活動未開啟抽獎模組，請先到活動設定勾選「抽獎」");
  return event;
}

/* ------------------------------ 獎項 ------------------------------ */

function prizeValues(input: z.infer<typeof prizeSchema>) {
  const { allowRepeatWinner, ...rest } = input;
  return { ...rest, allowRepeatWinner: allowRepeatWinner === "on" };
}

export async function createPrizeAction(eventId: string, _: FormState, form: FormData): Promise<FormState> {
  try {
    const { admin } = await requireEventRole(eventId, "admin");
    const event = await loadEvent(eventId);
    const input = prizeSchema.parse(Object.fromEntries(form));
    if (input.pool === "verified" && !hasOnsiteCheckin(event.modules)) return { error: "要限定「現場報到者」，請先開啟「現場自助報到」或「現場報到／領獎」模組" };
    if (input.pool === "stamps" && !event.boothsEnabled) return { error: "要限定「集章達標者」，請先開啟攤位集章" };
    const db = await getDb();
    const row = (await db.insert(prizes).values({ eventId, ...prizeValues(input) }).returning({ id: prizes.id }))[0];
    await audit(eventId, actor(admin), "prize.create", { prizeId: row.id, ...input }, await clientIp());
    refresh(eventId);
    return { ok: `已新增「${input.name}」` };
  } catch (e) {
    return fail(e);
  }
}

export async function updatePrizeAction(eventId: string, prizeId: string, _: FormState, form: FormData): Promise<FormState> {
  try {
    const { admin } = await requireEventRole(eventId, "admin");
    const event = await loadEvent(eventId);
    const input = prizeSchema.parse(Object.fromEntries(form));
    if (input.pool === "verified" && !hasOnsiteCheckin(event.modules)) return { error: "要限定「現場報到者」，請先開啟「現場自助報到」或「現場報到／領獎」模組" };
    if (input.pool === "stamps" && !event.boothsEnabled) return { error: "要限定「集章達標者」，請先開啟攤位集章" };
    const db = await getDb();
    const won = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(drawResults)
      .where(and(eq(drawResults.prizeId, prizeId), eq(drawResults.status, "won")))
      .then((r) => Number(r[0]?.n ?? 0));
    if (input.quantity < won) return { error: `已抽出 ${won} 位得主，名額不能少於 ${won}` };
    const rows = await db
      .update(prizes)
      .set(prizeValues(input))
      .where(and(eq(prizes.id, prizeId), eq(prizes.eventId, eventId)))
      .returning({ id: prizes.id });
    if (!rows[0]) return { error: "找不到獎項" };
    await audit(eventId, actor(admin), "prize.update", { prizeId, ...input }, await clientIp());
    refresh(eventId);
    return { ok: "已儲存" };
  } catch (e) {
    return fail(e);
  }
}

/** 已有抽獎紀錄的獎項不能刪除，避免稽核紀錄消失 */
export async function deletePrizeAction(eventId: string, prizeId: string) {
  const { admin } = await requireEventRole(eventId, "admin");
  const db = await getDb();
  const has = await db.select({ id: drawResults.id }).from(drawResults).where(eq(drawResults.prizeId, prizeId)).limit(1);
  if (has[0]) return;
  const rows = await db
    .delete(prizes)
    .where(and(eq(prizes.id, prizeId), eq(prizes.eventId, eventId)))
    .returning({ name: prizes.name });
  if (rows[0]) await audit(eventId, actor(admin), "prize.delete", { prizeId, name: rows[0].name }, await clientIp());
  refresh(eventId);
}

/* ------------------------------ 抽獎 ------------------------------ */

/** 把獎項放上大螢幕（抽獎前的預告畫面） */
export async function showPrizeAction(eventId: string, prizeId: string): Promise<FormState> {
  try {
    const { admin } = await requireEventRole(eventId, "host");
    await loadEvent(eventId);
    const db = await getDb();
    await db.update(eventState).set({ scene: { type: "draw", prizeId } }).where(eq(eventState.eventId, eventId));
    await publish(eventId, "scene.changed", { scene: { type: "draw", prizeId } }, { bumpVersion: true });
    await audit(eventId, actor(admin), "scene.change", { scene: { type: "draw", prizeId } });
    refresh(eventId);
    return { ok: "已上大螢幕" };
  } catch (e) {
    return fail(e);
  }
}

const drawSchema = z.object({
  count: z.coerce.number().int().min(1, "至少抽 1 位").max(200, "一次最多抽 200 位"),
  backups: z.coerce.number().int().min(0).max(50).default(0),
});

export type DrawState = (FormState & { drawId?: string; poolSize?: number; winners?: number }) | undefined;

export async function runDrawAction(eventId: string, prizeId: string, _: DrawState, form: FormData): Promise<DrawState> {
  try {
    const { admin } = await requireEventRole(eventId, "host");
    const event = await loadEvent(eventId);
    if (event.status === "ended") return { error: "活動已結束，無法再抽獎" };
    const prize = await getPrize(eventId, prizeId);
    if (!prize) return { error: "找不到獎項" };
    const input = drawSchema.parse(Object.fromEntries(form));
    const out = await runDraw({ event, prize, count: input.count, backups: input.backups, operator: admin });

    // 抽獎時自動切到該獎項的大螢幕畫面
    const db = await getDb();
    await db.update(eventState).set({ scene: { type: "draw", prizeId } }).where(eq(eventState.eventId, eventId));
    await publish(eventId, "scene.changed", { scene: { type: "draw", prizeId } });
    await publish(eventId, "draw.result", { prizeId, drawId: out.drawId }, { bumpVersion: true });
    await audit(
      eventId,
      actor(admin),
      "draw.run",
      { prizeId, prize: prize.name, drawId: out.drawId, poolSize: out.poolSize, poolHash: out.poolHash, winners: out.winners, backups: out.backups },
      await clientIp(),
    );
    refresh(eventId);
    return { ok: `抽出 ${out.winners.length} 位得主${out.backups.length ? `、${out.backups.length} 位備取` : ""}（資格人數 ${out.poolSize}）`, drawId: out.drawId, poolSize: out.poolSize, winners: out.winners.length };
  } catch (e) {
    return fail(e);
  }
}

export async function revokeAction(eventId: string, resultId: string, reason: string): Promise<FormState> {
  try {
    const { admin } = await requireEventRole(eventId, "host");
    const why = z.string().trim().min(1, "請填寫取消原因").max(60).parse(reason);
    const r = await revokeResult(eventId, resultId, admin.name, why);
    await publish(eventId, "draw.revoked", { prizeId: r.prizeId }, { bumpVersion: true });
    await audit(eventId, actor(admin), "draw.revoke", { resultId, participantId: r.participantId, reason: why }, await clientIp());
    refresh(eventId);
    return { ok: "已取消資格" };
  } catch (e) {
    return fail(e);
  }
}

export async function promoteAction(eventId: string, prizeId: string): Promise<FormState> {
  try {
    const { admin } = await requireEventRole(eventId, "host");
    const event = await loadEvent(eventId);
    const prize = await getPrize(eventId, prizeId);
    if (!prize) return { error: "找不到獎項" };
    const r = await promoteBackup(event, prize);
    await publish(eventId, "draw.revoked", { prizeId }, { bumpVersion: true });
    await audit(eventId, actor(admin), "draw.promote_backup", { prizeId, resultId: r.id, participantId: r.participantId }, await clientIp());
    refresh(eventId);
    return { ok: "已由備取遞補" };
  } catch (e) {
    return fail(e);
  }
}
