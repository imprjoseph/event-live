import "server-only";
import { and, asc, count, eq, inArray, ne, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { pollOptions, pollVotes, polls, type Scene } from "@/db/schema";
import { err } from "@/lib/http";
import { publish } from "@/lib/realtime";
import type { EventRow } from "./events";

export type PollRow = typeof polls.$inferSelect;
export type PollOptionRow = typeof pollOptions.$inferSelect;
export type PollWithOptions = PollRow & { options: PollOptionRow[] };
export type PollStatus = "draft" | "open" | "closed";

/** 評分題固定 1–5 分 */
export const RATING_MAX = 5;
export const KIND_LABEL = { single: "單選", multi: "複選", rating: "評分" } as const;
export const RESULT_LABEL = { live: "即時公布", after_close: "截止後公布", hidden: "不公布" } as const;
export const CHART_LABEL = { bar: "長條圖", pie: "圓餅圖", percent: "大字百分比" } as const;

/** 設了倒數的投票，時間到就視為已截止（不必等排程把狀態改掉） */
export function pollStatus(p: Pick<PollRow, "status" | "closesAt">, now = Date.now()): PollStatus {
  if (p.status === "open" && p.closesAt && p.closesAt.getTime() <= now) return "closed";
  return p.status;
}

/** 參加者能不能看到結果：即時公布＝投完票或截止後；截止後公布＝截止後；不公布＝都不行 */
export function resultsVisibleToVoter(p: Pick<PollRow, "resultMode">, status: PollStatus, voted: boolean) {
  if (p.resultMode === "hidden") return false;
  if (p.resultMode === "after_close") return status === "closed";
  return voted || status === "closed";
}

/** 大螢幕能不能顯示結果 */
export function resultsVisibleOnScreen(p: Pick<PollRow, "resultMode">, status: PollStatus) {
  if (p.resultMode === "hidden") return false;
  if (p.resultMode === "after_close") return status === "closed";
  return true;
}

/* ------------------------------------------------------------------ */
/* 讀取                                                                */
/* ------------------------------------------------------------------ */

async function withOptions(rows: PollRow[]): Promise<PollWithOptions[]> {
  if (!rows.length) return [];
  const db = await getDb();
  const opts = await db
    .select()
    .from(pollOptions)
    .where(
      inArray(
        pollOptions.pollId,
        rows.map((r) => r.id),
      ),
    )
    .orderBy(asc(pollOptions.sort));
  return rows.map((r) => ({ ...r, options: opts.filter((o) => o.pollId === r.id) }));
}

export async function listPolls(eventId: string, opts: { includeDrafts?: boolean } = {}): Promise<PollWithOptions[]> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(polls)
    .where(opts.includeDrafts === false ? and(eq(polls.eventId, eventId), ne(polls.status, "draft")) : eq(polls.eventId, eventId))
    .orderBy(asc(polls.sort), asc(polls.createdAt));
  return withOptions(rows);
}

export async function getPoll(eventId: string, pollId: string): Promise<PollWithOptions | null> {
  if (!/^[0-9a-f-]{36}$/i.test(pollId)) return null;
  const db = await getDb();
  const rows = await db
    .select()
    .from(polls)
    .where(and(eq(polls.eventId, eventId), eq(polls.id, pollId)))
    .limit(1);
  return (await withOptions(rows))[0] ?? null;
}

export async function voteCount(pollId: string) {
  const db = await getDb();
  const [r] = await db.select({ n: count() }).from(pollVotes).where(eq(pollVotes.pollId, pollId));
  return r?.n ?? 0;
}

/* ------------------------------------------------------------------ */
/* 計票（大螢幕與手機頻繁讀取：快取 1 秒並合併同時進來的查詢）               */
/* ------------------------------------------------------------------ */

export type Tally = {
  total: number;
  /** 選項 ID → 票數（單選、複選） */
  counts: Record<string, number>;
  /** 評分 1–5 各幾票（index 0 = 1 分） */
  ratings: number[];
  avg: number | null;
};

async function computeTally(poll: Pick<PollRow, "id" | "kind">): Promise<Tally> {
  const db = await getDb();
  const [{ total }] = await db.select({ total: count() }).from(pollVotes).where(eq(pollVotes.pollId, poll.id));
  const ratings = Array.from({ length: RATING_MAX }, () => 0);
  const counts: Record<string, number> = {};
  let avg: number | null = null;
  if (poll.kind === "rating") {
    const rows = await db
      .select({ rating: pollVotes.rating, n: count() })
      .from(pollVotes)
      .where(eq(pollVotes.pollId, poll.id))
      .groupBy(pollVotes.rating);
    let sum = 0;
    let n = 0;
    for (const r of rows) {
      if (r.rating && r.rating >= 1 && r.rating <= RATING_MAX) {
        ratings[r.rating - 1] = r.n;
        sum += r.rating * r.n;
        n += r.n;
      }
    }
    avg = n ? Math.round((sum / n) * 10) / 10 : null;
  } else {
    const rows = await db.execute<{ opt: string; n: number }>(
      sql`select opt, count(*)::int as n from ${pollVotes}, jsonb_array_elements_text(${pollVotes.optionIds}) as opt where ${pollVotes.pollId} = ${poll.id} group by opt`,
    );
    // postgres-js 回傳陣列；PGlite 回傳 { rows }
    const list = (Array.isArray(rows) ? rows : (rows as unknown as { rows: { opt: string; n: number }[] }).rows) as { opt: string; n: number }[];
    for (const r of list) counts[r.opt] = Number(r.n);
  }
  return { total, counts, ratings, avg };
}

const g = globalThis as unknown as { __tallyCache?: Map<string, { at: number; p: Promise<Tally> }> };
const tallyCache = (g.__tallyCache ??= new Map());
const TALLY_TTL = 1_000;

export function getTally(poll: Pick<PollRow, "id" | "kind">): Promise<Tally> {
  const hit = tallyCache.get(poll.id);
  if (hit && Date.now() - hit.at < TALLY_TTL) return hit.p;
  const p = computeTally(poll);
  tallyCache.set(poll.id, { at: Date.now(), p });
  p.catch(() => tallyCache.delete(poll.id));
  return p;
}

export function invalidateTally(pollId: string) {
  tallyCache.delete(pollId);
}

/* ------------------------------------------------------------------ */
/* 投票                                                                */
/* ------------------------------------------------------------------ */

export type VoteInput = { optionIds?: string[]; rating?: number };
export type MyVote = { optionIds: string[]; rating: number | null };

export async function myVotes(pollIds: string[], participantId: string): Promise<Map<string, MyVote>> {
  if (!pollIds.length) return new Map();
  const db = await getDb();
  const rows = await db
    .select({ pollId: pollVotes.pollId, optionIds: pollVotes.optionIds, rating: pollVotes.rating })
    .from(pollVotes)
    .where(and(eq(pollVotes.participantId, participantId), inArray(pollVotes.pollId, pollIds)));
  return new Map(rows.map((r) => [r.pollId, { optionIds: r.optionIds, rating: r.rating }]));
}

/** 檢查選票內容（伺服器端唯一依據，前端只是方便） */
export function validateVote(poll: PollWithOptions, input: VoteInput): MyVote {
  if (poll.kind === "rating") {
    const r = input.rating;
    if (!Number.isInteger(r) || r! < 1 || r! > RATING_MAX) throw err.bad(`請選擇 1–${RATING_MAX} 分`, "bad_rating");
    return { optionIds: [], rating: r! };
  }
  const ids = [...new Set(input.optionIds ?? [])];
  const valid = new Set(poll.options.map((o) => o.id));
  if (!ids.length) throw err.bad("請選擇一個選項", "no_choice");
  if (ids.some((id) => !valid.has(id))) throw err.bad("選項已更新，請重新整理後再投", "bad_option");
  if (poll.kind === "single" && ids.length !== 1) throw err.bad("這題只能選一個", "too_many");
  const max = Math.max(1, Math.min(poll.maxChoices, poll.options.length));
  if (poll.kind === "multi" && ids.length > max) throw err.bad(`最多選 ${max} 個`, "too_many");
  // 依選項順序存放，方便比對與顯示
  return { optionIds: poll.options.filter((o) => ids.includes(o.id)).map((o) => o.id), rating: null };
}

/* 每台伺服器每個投票每秒最多推播一次計票更新，避免湧入時塞爆即時通道；大螢幕另有定時補抓 */
const gl = globalThis as unknown as { __tallyPush?: Map<string, number> };
const lastPush = (gl.__tallyPush ??= new Map());

export async function announceTally(eventId: string, pollId: string) {
  const now = Date.now();
  if (now - (lastPush.get(pollId) ?? 0) < 1_000) return;
  lastPush.set(pollId, now);
  await publish(eventId, "poll.tally", { pollId });
}

/**
 * 投票：同一人同一題只有一筆（資料庫唯一約束）。
 * 允許改票時覆蓋原選擇；不允許時重複送出回傳原本的票（already = true），重試安全。
 */
export async function castVote(event: EventRow, poll: PollWithOptions, participantId: string, input: VoteInput, now = Date.now()) {
  if (pollStatus(poll, now) !== "open") throw err.bad(poll.status === "draft" ? "投票尚未開始" : "投票已截止", "poll_closed");
  const vote = validateVote(poll, input);
  const db = await getDb();
  const inserted = await db
    .insert(pollVotes)
    .values({ pollId: poll.id, participantId, optionIds: vote.optionIds, rating: vote.rating })
    .onConflictDoNothing({ target: [pollVotes.pollId, pollVotes.participantId] })
    .returning({ id: pollVotes.id });
  let result: { vote: MyVote; status: "created" | "changed" | "already" };
  if (inserted[0]) {
    result = { vote, status: "created" };
  } else if (poll.allowChange) {
    await db
      .update(pollVotes)
      .set({ optionIds: vote.optionIds, rating: vote.rating, updatedAt: new Date() })
      .where(and(eq(pollVotes.pollId, poll.id), eq(pollVotes.participantId, participantId)));
    result = { vote, status: "changed" };
  } else {
    const prev = (await myVotes([poll.id], participantId)).get(poll.id)!;
    return { vote: prev, status: "already" as const };
  }
  invalidateTally(poll.id);
  await announceTally(event.id, poll.id);
  return result;
}

/* ------------------------------------------------------------------ */
/* 大螢幕                                                              */
/* ------------------------------------------------------------------ */

export async function pollScreenData(event: EventRow, pollId: string) {
  const poll = await getPoll(event.id, pollId);
  if (!poll) return null;
  const now = Date.now();
  const status = pollStatus(poll, now);
  const tally = await getTally(poll);
  const visible = resultsVisibleOnScreen(poll, status);
  return {
    id: poll.id,
    title: poll.title,
    kind: poll.kind,
    maxChoices: poll.maxChoices,
    chart: poll.chart,
    resultMode: poll.resultMode,
    status,
    closesAt: poll.closesAt && status === "open" ? poll.closesAt.getTime() : null,
    serverTime: now,
    options: poll.options.map((o) => ({ id: o.id, label: o.label, emoji: o.emoji })),
    total: tally.total,
    // 未公布結果時只給參與人數，不給票數
    tally: visible ? { counts: tally.counts, ratings: tally.ratings, avg: tally.avg } : null,
  };
}

export type PollScreenData = NonNullable<Awaited<ReturnType<typeof pollScreenData>>>;

export async function pollSnapshot(event: EventRow, scene: Scene) {
  if (scene.type !== "poll" || !event.modules.poll) return null;
  return pollScreenData(event, scene.pollId);
}

/* ------------------------------------------------------------------ */
/* 手機                                                                */
/* ------------------------------------------------------------------ */

/** 給參加者看的投票：已開始的（開放中在前），附上自己的票與可公開的結果 */
export async function phonePolls(event: EventRow, participantId: string) {
  const list = await listPolls(event.id, { includeDrafts: false });
  const now = Date.now();
  const mine = await myVotes(
    list.map((p) => p.id),
    participantId,
  );
  const out = await Promise.all(
    list.map(async (p) => {
      const status = pollStatus(p, now);
      const myVote = mine.get(p.id) ?? null;
      const visible = resultsVisibleToVoter(p, status, !!myVote);
      const tally = visible ? await getTally(p) : null;
      return {
        id: p.id,
        title: p.title,
        kind: p.kind,
        maxChoices: Math.max(1, Math.min(p.maxChoices, p.options.length)),
        allowChange: p.allowChange,
        resultMode: p.resultMode,
        status,
        closesAt: p.closesAt && status === "open" ? p.closesAt.getTime() : null,
        options: p.options.map((o) => ({ id: o.id, label: o.label, emoji: o.emoji })),
        myVote,
        results: tally,
      };
    }),
  );
  // 開放中的排前面，其餘依原順序
  return { serverTime: now, polls: out.sort((a, b) => Number(b.status === "open") - Number(a.status === "open")) };
}

export type PhonePoll = Awaited<ReturnType<typeof phonePolls>>["polls"][number];

/** 手機首頁徽章：目前開放中的投票數 */
export async function openPollCount(eventId: string) {
  const db = await getDb();
  const [r] = await db
    .select({ n: count() })
    .from(polls)
    .where(and(eq(polls.eventId, eventId), eq(polls.status, "open"), sql`(${polls.closesAt} is null or ${polls.closesAt} > now())`));
  return r?.n ?? 0;
}
