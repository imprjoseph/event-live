"use server";

import { revalidatePath } from "next/cache";
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { eventState, pollOptions, pollVotes, polls, type Scene } from "@/db/schema";
import { audit } from "@/lib/audit";
import { requireEventRole } from "@/lib/auth";
import { ApiError, clientIp } from "@/lib/http";
import { publish } from "@/lib/realtime";
import { getEventById, getState, invalidateStateCache } from "@/server/events";
import { getPoll, invalidateTally, voteCount } from "@/server/polls";
import { parseOptionLine } from "@/lib/poll-options";
import type { FormState } from "./actions";

const MAX_OPTIONS = 12;

function fail(e: unknown): FormState {
  if (e instanceof ApiError) return { error: e.message };
  if (e instanceof z.ZodError) return { error: e.issues[0]?.message ?? "輸入格式錯誤" };
  console.error(e);
  return { error: "系統忙碌中，請稍後再試" };
}

const actor = (a: { id: string; name: string }) => ({ type: "admin" as const, id: a.id, name: a.name });
const refresh = (eventId: string) => {
  revalidatePath(`/admin/events/${eventId}/polls`);
  revalidatePath(`/admin/events/${eventId}`);
};

async function loadEvent(eventId: string) {
  const event = await getEventById(eventId);
  if (!event) throw new ApiError(404, "not_found", "找不到活動");
  if (!event.modules.poll) throw new ApiError(400, "poll_disabled", "此活動未開啟投票模組，請先到活動設定勾選「投票」");
  return event;
}

async function loadPoll(eventId: string, pollId: string) {
  const poll = await getPoll(eventId, pollId);
  if (!poll) throw new ApiError(404, "not_found", "找不到這個投票");
  return poll;
}

const pollSchema = z
  .object({
    title: z.string().trim().min(1, "請輸入題目").max(80, "題目最多 80 字"),
    kind: z.enum(["single", "multi", "rating"]),
    options: z.string().max(2000).default(""),
    maxChoices: z.coerce.number().int().min(1).max(MAX_OPTIONS).default(2),
    allowChange: z.literal("on").optional(),
    resultMode: z.enum(["live", "after_close", "hidden"]),
    chart: z.enum(["bar", "pie", "percent"]),
    sort: z.coerce.number().int().min(0).max(999).default(0),
  })
  .transform((v) => ({
    ...v,
    lines: v.options
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean),
  }))
  .superRefine((v, ctx) => {
    if (v.kind === "rating") return;
    if (v.lines.length < 2) ctx.addIssue({ code: "custom", message: "請至少輸入 2 個選項（一行一個）" });
    if (v.lines.length > MAX_OPTIONS) ctx.addIssue({ code: "custom", message: `選項最多 ${MAX_OPTIONS} 個` });
    if (v.lines.some((l) => l.length > 40)) ctx.addIssue({ code: "custom", message: "每個選項最多 40 字" });
    if (new Set(v.lines).size !== v.lines.length) ctx.addIssue({ code: "custom", message: "選項不能重複" });
    if (v.kind === "multi" && v.maxChoices < 2) ctx.addIssue({ code: "custom", message: "複選至少可選 2 個" });
  });

type PollInput = z.infer<typeof pollSchema>;

function pollValues(input: PollInput) {
  return {
    title: input.title,
    kind: input.kind,
    maxChoices: input.kind === "multi" ? Math.min(input.maxChoices, input.lines.length) : 1,
    allowChange: input.allowChange === "on",
    resultMode: input.resultMode,
    chart: input.chart,
    sort: input.sort,
  };
}

function optionRows(pollId: string, input: PollInput) {
  if (input.kind === "rating") return [];
  return input.lines.map((l, i) => ({ pollId, sort: i, ...parseOptionLine(l) }));
}

/** 投票狀態改變：手機（版本號）與大螢幕（計票）都要更新 */
async function announce(eventId: string, pollId: string) {
  invalidateTally(pollId);
  invalidateStateCache(eventId);
  await publish(eventId, "poll.tally", { pollId }, { bumpVersion: true });
}

async function setScene(eventId: string, scene: Scene) {
  const db = await getDb();
  await db.update(eventState).set({ scene }).where(eq(eventState.eventId, eventId));
  await publish(eventId, "scene.changed", { scene }, { bumpVersion: true });
}

/* ------------------------------ 題目 ------------------------------ */

export async function createPollAction(eventId: string, _: FormState, form: FormData): Promise<FormState> {
  try {
    const { admin } = await requireEventRole(eventId, "admin");
    await loadEvent(eventId);
    const input = pollSchema.parse(Object.fromEntries(form));
    const db = await getDb();
    const id = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(polls)
        .values({ eventId, ...pollValues(input) })
        .returning({ id: polls.id });
      const opts = optionRows(row.id, input);
      if (opts.length) await tx.insert(pollOptions).values(opts);
      return row.id;
    });
    await audit(eventId, actor(admin), "poll.create", { pollId: id, title: input.title, kind: input.kind }, await clientIp());
    refresh(eventId);
    return { ok: `已新增「${input.title}」` };
  } catch (e) {
    return fail(e);
  }
}

/**
 * 編輯：已有人投票時不能改題型或增減選項（會讓既有票數失去意義），只能修改文字。
 * 要大改請先「清除票數」。
 */
export async function updatePollAction(eventId: string, pollId: string, _: FormState, form: FormData): Promise<FormState> {
  try {
    const { admin } = await requireEventRole(eventId, "admin");
    await loadEvent(eventId);
    const poll = await loadPoll(eventId, pollId);
    const input = pollSchema.parse(Object.fromEntries(form));
    const votes = await voteCount(pollId);
    const sameShape = input.kind === poll.kind && (input.kind === "rating" || input.lines.length === poll.options.length);
    if (votes > 0 && !sameShape) return { error: `已有 ${votes} 人投票，不能更改題型或增減選項；請先「清除票數」` };
    const db = await getDb();
    await db.transaction(async (tx) => {
      await tx.update(polls).set(pollValues(input)).where(and(eq(polls.id, pollId), eq(polls.eventId, eventId)));
      if (sameShape) {
        // 選項數量不變：就地修改文字，保留選項 ID（既有票數不受影響）
        const next = optionRows(pollId, input);
        for (const [i, o] of poll.options.entries()) {
          await tx.update(pollOptions).set({ label: next[i].label, emoji: next[i].emoji }).where(eq(pollOptions.id, o.id));
        }
      } else {
        await tx.delete(pollOptions).where(eq(pollOptions.pollId, pollId));
        const opts = optionRows(pollId, input);
        if (opts.length) await tx.insert(pollOptions).values(opts);
      }
    });
    await audit(eventId, actor(admin), "poll.update", { pollId, title: input.title, kind: input.kind }, await clientIp());
    await announce(eventId, pollId);
    refresh(eventId);
    return { ok: "已儲存" };
  } catch (e) {
    return fail(e);
  }
}

export async function deletePollAction(eventId: string, pollId: string) {
  const { admin } = await requireEventRole(eventId, "admin");
  const poll = await loadPoll(eventId, pollId);
  const votes = await voteCount(pollId);
  const db = await getDb();
  await db.delete(polls).where(and(eq(polls.id, pollId), eq(polls.eventId, eventId)));
  const state = await getState(eventId);
  if (state.scene.type === "poll" && state.scene.pollId === pollId) await setScene(eventId, { type: "idle" });
  await audit(eventId, actor(admin), "poll.delete", { pollId, title: poll.title, votes }, await clientIp());
  invalidateTally(pollId);
  refresh(eventId);
}

/* ------------------------------ 主持人操作 ------------------------------ */

const openSchema = z.object({
  seconds: z.coerce.number().int().min(0).max(3600).default(0),
  show: z.boolean().default(true),
});

/** 開始（或重新開放）投票；可設倒數秒數，並同時切到大螢幕 */
export async function openPollAction(eventId: string, pollId: string, opts: { seconds: number; show: boolean }): Promise<FormState> {
  try {
    const { admin } = await requireEventRole(eventId, "host");
    await loadEvent(eventId);
    const poll = await loadPoll(eventId, pollId);
    if (poll.kind !== "rating" && poll.options.length < 2) return { error: "請先設定至少 2 個選項" };
    const { seconds, show } = openSchema.parse(opts);
    const now = new Date();
    const db = await getDb();
    await db
      .update(polls)
      .set({ status: "open", openedAt: now, closesAt: seconds ? new Date(now.getTime() + seconds * 1000) : null })
      .where(eq(polls.id, pollId));
    if (show) await setScene(eventId, { type: "poll", pollId });
    await announce(eventId, pollId);
    await audit(eventId, actor(admin), "poll.open", { pollId, seconds, show }, await clientIp());
    refresh(eventId);
    return { ok: seconds ? `投票開始，${seconds} 秒後截止` : "投票開始" };
  } catch (e) {
    return fail(e);
  }
}

export async function closePollAction(eventId: string, pollId: string): Promise<FormState> {
  try {
    const { admin } = await requireEventRole(eventId, "host");
    await loadPoll(eventId, pollId);
    const db = await getDb();
    // 已設倒數且尚未到期：截止時間改為現在；已過期則保留原截止時間
    await db
      .update(polls)
      .set({ status: "closed", closesAt: sql`least(coalesce(${polls.closesAt}, now()), now())` })
      .where(eq(polls.id, pollId));
    await announce(eventId, pollId);
    await audit(eventId, actor(admin), "poll.close", { pollId, votes: await voteCount(pollId) }, await clientIp());
    refresh(eventId);
    return { ok: "已截止" };
  } catch (e) {
    return fail(e);
  }
}

export async function showPollAction(eventId: string, pollId: string): Promise<FormState> {
  try {
    const { admin } = await requireEventRole(eventId, "host");
    await loadEvent(eventId);
    await loadPoll(eventId, pollId);
    await setScene(eventId, { type: "poll", pollId });
    await audit(eventId, actor(admin), "scene.change", { scene: { type: "poll", pollId } });
    refresh(eventId);
    return { ok: "已上大螢幕" };
  } catch (e) {
    return fail(e);
  }
}

/** 公布結果：改為「即時公布」，大螢幕與手機立即顯示票數 */
export async function revealPollAction(eventId: string, pollId: string): Promise<FormState> {
  try {
    const { admin } = await requireEventRole(eventId, "host");
    await loadPoll(eventId, pollId);
    const db = await getDb();
    await db.update(polls).set({ resultMode: "live" }).where(eq(polls.id, pollId));
    await announce(eventId, pollId);
    await audit(eventId, actor(admin), "poll.reveal", { pollId }, await clientIp());
    refresh(eventId);
    return { ok: "已公布結果" };
  } catch (e) {
    return fail(e);
  }
}

/** 清除票數並回到「準備中」（例如彩排後）。不可復原 */
export async function resetPollAction(eventId: string, pollId: string) {
  const { admin } = await requireEventRole(eventId, "admin");
  const poll = await loadPoll(eventId, pollId);
  const db = await getDb();
  const removed = await db.delete(pollVotes).where(eq(pollVotes.pollId, pollId)).returning({ id: pollVotes.id });
  await db.update(polls).set({ status: "draft", openedAt: null, closesAt: null }).where(eq(polls.id, pollId));
  await announce(eventId, pollId);
  await audit(eventId, actor(admin), "poll.reset", { pollId, title: poll.title, votes: removed.length }, await clientIp());
  refresh(eventId);
}

/** 調整順序：與相鄰題目交換 */
export async function movePollAction(eventId: string, pollId: string, dir: -1 | 1) {
  await requireEventRole(eventId, "admin");
  const db = await getDb();
  const list = await db.select({ id: polls.id }).from(polls).where(eq(polls.eventId, eventId)).orderBy(asc(polls.sort), asc(polls.createdAt));
  const i = list.findIndex((p) => p.id === pollId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  await db.transaction(async (tx) => {
    for (const [k, p] of list.entries()) await tx.update(polls).set({ sort: k }).where(eq(polls.id, p.id));
  });
  refresh(eventId);
}
