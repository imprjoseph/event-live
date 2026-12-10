"use server";

import { revalidatePath } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { booths } from "@/db/schema";
import { audit } from "@/lib/audit";
import { requireEventRole } from "@/lib/auth";
import { randomCode, randomDigits } from "@/lib/crypto";
import { ApiError, clientIp } from "@/lib/http";
import type { FormState } from "./actions";

const boothSchema = z.object({
  name: z.string().trim().min(1, "請輸入攤位名稱").max(30, "攤位名稱最多 30 字"),
  emoji: z.string().trim().min(1).max(8).default("🎪"),
  description: z.string().trim().max(80, "說明最多 80 字").default(""),
  verifyMode: z.enum(["self", "code", "staff"]),
  sort: z.coerce.number().int().min(0).max(999).default(0),
});

function fail(e: unknown): FormState {
  if (e instanceof ApiError) return { error: e.message };
  if (e instanceof z.ZodError) return { error: e.issues[0]?.message ?? "輸入格式錯誤" };
  console.error(e);
  return { error: "系統忙碌中，請稍後再試" };
}

const actor = (a: { id: string; name: string }) => ({ type: "admin" as const, id: a.id, name: a.name });
const paths = (eventId: string) => {
  revalidatePath(`/admin/events/${eventId}/booths`);
  revalidatePath(`/admin/events/${eventId}`);
};

export async function createBoothAction(eventId: string, _: FormState, form: FormData): Promise<FormState> {
  try {
    const { admin } = await requireEventRole(eventId, "admin");
    const input = boothSchema.parse(Object.fromEntries(form));
    const db = await getDb();
    const row = (
      await db
        .insert(booths)
        .values({ eventId, ...input, publicCode: randomCode(8), verifyCode: randomDigits(4) })
        .returning({ id: booths.id })
    )[0];
    await audit(eventId, actor(admin), "booth.create", { boothId: row.id, name: input.name }, await clientIp());
    paths(eventId);
    return { ok: `已新增「${input.name}」` };
  } catch (e) {
    return fail(e);
  }
}

export async function updateBoothAction(eventId: string, boothId: string, _: FormState, form: FormData): Promise<FormState> {
  try {
    const { admin } = await requireEventRole(eventId, "admin");
    const input = boothSchema.parse(Object.fromEntries(form));
    const db = await getDb();
    const rows = await db
      .update(booths)
      .set(input)
      .where(and(eq(booths.id, boothId), eq(booths.eventId, eventId)))
      .returning({ id: booths.id });
    if (!rows[0]) return { error: "找不到攤位" };
    await audit(eventId, actor(admin), "booth.update", { boothId, ...input }, await clientIp());
    paths(eventId);
    return { ok: "已儲存" };
  } catch (e) {
    return fail(e);
  }
}

/** 重新產生驗證碼（驗證碼外流時使用） */
export async function rotateBoothCodeAction(eventId: string, boothId: string) {
  const { admin } = await requireEventRole(eventId, "admin");
  const db = await getDb();
  await db
    .update(booths)
    .set({ verifyCode: randomDigits(4) })
    .where(and(eq(booths.id, boothId), eq(booths.eventId, eventId)));
  await audit(eventId, actor(admin), "booth.rotate_code", { boothId }, await clientIp());
  paths(eventId);
}

/** 重新產生工作人員連結：舊連結（含已分享出去的）立即失效 */
export async function resetStaffLinkAction(eventId: string, boothId: string) {
  const { admin } = await requireEventRole(eventId, "admin");
  const db = await getDb();
  await db
    .update(booths)
    .set({ staffKeyVersion: sql`${booths.staffKeyVersion} + 1` })
    .where(and(eq(booths.id, boothId), eq(booths.eventId, eventId)));
  await audit(eventId, actor(admin), "booth.staff_link_reset", { boothId }, await clientIp());
  paths(eventId);
}

/** 刪除攤位會一併刪除該攤的集章紀錄，因此限 owner/admin 且寫入稽核 */
export async function deleteBoothAction(eventId: string, boothId: string) {
  const { admin } = await requireEventRole(eventId, "admin");
  const db = await getDb();
  const rows = await db
    .delete(booths)
    .where(and(eq(booths.id, boothId), eq(booths.eventId, eventId)))
    .returning({ name: booths.name });
  if (rows[0]) await audit(eventId, actor(admin), "booth.delete", { boothId, name: rows[0].name }, await clientIp());
  paths(eventId);
}
