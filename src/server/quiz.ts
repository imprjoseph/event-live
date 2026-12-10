import "server-only";
import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { participants, quizAnswers, quizQuestions, type QuizOption, type Scene } from "@/db/schema";
import { err } from "@/lib/http";
import type { ImportedQuestion } from "@/lib/quiz-import";
import { optionId } from "@/lib/quiz-options";
import { publish } from "@/lib/realtime";
import type { EventRow } from "./events";

export type QuizRow = typeof quizQuestions.$inferSelect;
/** ready = 已出題、預備倒數中（opened_at 在未來），倒數結束才開始作答 */
export type QuizStatus = "draft" | "ready" | "open" | "closed" | "revealed";

/**
 * 從手機輪詢較慢的畫面（待機、簽到牆…）直接出題時，先預備倒數再開始作答，
 * 讓每支手機都有時間切換成快速輪詢、看到題目，不會一出題就少掉好幾秒。
 * 必須大於待機時的手機輪詢間隔（POLL_MS.home.idle 10 秒）。
 */
export const READY_MS = 10_000;

export const QUIZ_KIND_LABEL = { single: "單選", multi: "複選", truefalse: "是非" } as const;
export const TRUE_FALSE: QuizOption[] = [
  { id: "t", label: "⭕ 對" },
  { id: "f", label: "❌ 錯" },
];
/** 截止後仍接受的網路延遲寬限（毫秒）：手機在最後一秒按下，封包晚到也算數 */
export const ANSWER_GRACE_MS = 1_500;

/** 設了倒數的題目，時間到就視為已截止（不必等排程改狀態） */
export function quizStatus(q: Pick<QuizRow, "status" | "closesAt"> & { openedAt?: Date | null }, now = Date.now()): QuizStatus {
  if (q.status === "open" && q.closesAt && q.closesAt.getTime() <= now) return "closed";
  if (q.status === "open" && q.openedAt && q.openedAt.getTime() > now) return "ready";
  return q.status;
}

/**
 * 計分：答錯 0 分；答對拿滿分，開啟速度加成時越快越高——
 * 一出題就答得滿分，最後一秒答得一半（與 SQL 版 rescore 公式一致）。
 */
export function scoreFor(q: Pick<QuizRow, "points" | "speedBonus" | "timeLimitSec">, correct: boolean, elapsedMs: number) {
  if (!correct) return 0;
  if (!q.speedBonus) return q.points;
  const limit = q.timeLimitSec * 1000;
  const frac = Math.min(Math.max(elapsedMs, 0), limit) / limit;
  return Math.round(q.points * (1 - frac / 2));
}

/** 兩個選項集合是否完全相同（複選題須全對才算對） */
export function sameChoice(a: string[], b: string[]) {
  if (a.length !== b.length) return false;
  const s = new Set(a);
  return b.every((x) => s.has(x));
}

/* ------------------------------------------------------------------ */
/* 讀取                                                                */
/* ------------------------------------------------------------------ */

export async function listQuestions(eventId: string): Promise<QuizRow[]> {
  const db = await getDb();
  return db.select().from(quizQuestions).where(eq(quizQuestions.eventId, eventId)).orderBy(asc(quizQuestions.sort), asc(quizQuestions.createdAt));
}

/** 一個活動最多幾題（批次匯入時檢查） */
export const QUIZ_MAX_QUESTIONS = 300;

/**
 * 批次新增題目（已由 parseQuizImport 驗證），排在現有題目之後，全部成功或全部不新增。
 * 與單題新增一樣都是「準備中」，不會影響進行中的題目。
 */
export async function importQuestions(eventId: string, items: ImportedQuestion[]): Promise<number> {
  if (items.length === 0) return 0;
  const db = await getDb();
  return db.transaction(async (tx) => {
    const [{ n, maxSort }] = await tx
      .select({ n: count(), maxSort: sql<number>`coalesce(max(${quizQuestions.sort}), -1)::int` })
      .from(quizQuestions)
      .where(eq(quizQuestions.eventId, eventId));
    if (n + items.length > QUIZ_MAX_QUESTIONS) throw err.bad(`每個活動最多 ${QUIZ_MAX_QUESTIONS} 題，目前已有 ${n} 題`, "too_many_questions");
    const rows = items.map((q, i) => {
      const options: QuizOption[] = q.kind === "truefalse" ? TRUE_FALSE : q.options.map((label) => ({ id: optionId(), label }));
      return {
        eventId,
        prompt: q.prompt,
        kind: q.kind,
        options,
        correct: q.correct.map((c) => options[c].id),
        timeLimitSec: q.timeLimitSec,
        points: q.points,
        speedBonus: q.speedBonus,
        sort: Math.min(maxSort + 1 + i, 999),
      };
    });
    await tx.insert(quizQuestions).values(rows);
    return rows.length;
  });
}

export async function getQuestion(eventId: string, id: string): Promise<QuizRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const db = await getDb();
  const [row] = await db
    .select()
    .from(quizQuestions)
    .where(and(eq(quizQuestions.eventId, eventId), eq(quizQuestions.id, id)))
    .limit(1);
  return row ?? null;
}

/** 目前題目：最近一次出題的那一題（手機作答頁顯示這題） */
async function currentQuestion(eventId: string): Promise<{ q: QuizRow; number: number; total: number } | null> {
  const list = await listQuestionsCached(eventId);
  const started = list.filter((q) => q.status !== "draft" && q.openedAt);
  if (!started.length) return null;
  const q = started.reduce((a, b) => (b.openedAt!.getTime() > a.openedAt!.getTime() ? b : a));
  return { q, number: list.findIndex((x) => x.id === q.id) + 1, total: list.length };
}

/* 手機會頻繁讀取題目清單：每場活動快取 1 秒，同時進來的請求共用一次查詢 */
const g = globalThis as unknown as {
  __quizList?: Map<string, { at: number; p: Promise<QuizRow[]> }>;
  __quizTally?: Map<string, { at: number; p: Promise<QuizTally> }>;
  __quizBoard?: Map<string, { at: number; p: Promise<Board> }>;
  __quizPush?: Map<string, number>;
};
const listCache = (g.__quizList ??= new Map());
const tallyCache = (g.__quizTally ??= new Map());
const boardCache = (g.__quizBoard ??= new Map());
const lastPush = (g.__quizPush ??= new Map());

function cached<T>(map: Map<string, { at: number; p: Promise<T> }>, key: string, ttl: number, fn: () => Promise<T>): Promise<T> {
  const hit = map.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.p;
  const p = fn();
  map.set(key, { at: Date.now(), p });
  p.catch(() => map.delete(key));
  return p;
}

function listQuestionsCached(eventId: string) {
  return cached(listCache, eventId, 1_000, () => listQuestions(eventId));
}

/** 題目或成績有變動：清掉這場活動的快取 */
export function invalidateQuiz(eventId: string, questionId?: string) {
  listCache.delete(eventId);
  boardCache.delete(eventId);
  if (questionId) tallyCache.delete(questionId);
}

/* ------------------------------------------------------------------ */
/* 作答統計                                                            */
/* ------------------------------------------------------------------ */

export type QuizTally = { total: number; counts: Record<string, number>; correct: number };

async function computeTally(q: Pick<QuizRow, "id">): Promise<QuizTally> {
  const db = await getDb();
  const [agg] = await db
    .select({ total: count(), correct: sql<number>`count(*) filter (where ${quizAnswers.isCorrect})::int` })
    .from(quizAnswers)
    .where(eq(quizAnswers.questionId, q.id));
  const rows = await db.execute<{ opt: string; n: number }>(
    sql`select opt, count(*)::int as n from ${quizAnswers}, jsonb_array_elements_text(${quizAnswers.choice}) as opt where ${quizAnswers.questionId} = ${q.id} group by opt`,
  );
  // postgres-js 回傳陣列；PGlite 回傳 { rows }
  const list = (Array.isArray(rows) ? rows : (rows as unknown as { rows: { opt: string; n: number }[] }).rows) as { opt: string; n: number }[];
  const counts: Record<string, number> = {};
  for (const r of list) counts[r.opt] = Number(r.n);
  return { total: agg?.total ?? 0, correct: Number(agg?.correct ?? 0), counts };
}

export function getQuizTally(q: Pick<QuizRow, "id">) {
  return cached(tallyCache, q.id, 1_000, () => computeTally(q));
}

/* ------------------------------------------------------------------ */
/* 排行榜：只計已公布答案的題目（避免排名洩漏尚未公布的答案）               */
/* ------------------------------------------------------------------ */

export type BoardRow = { id: string; name: string; avatar: string; seq: number | null; score: number; correct: number; timeMs: number; rank: number };
export type Board = { rows: BoardRow[]; byId: Map<string, BoardRow>; revealed: number };

async function computeBoard(eventId: string): Promise<Board> {
  const db = await getDb();
  const rows = await db
    .select({
      id: participants.id,
      name: participants.displayName,
      avatar: participants.avatar,
      seq: participants.seq,
      score: sql<number>`sum(${quizAnswers.score})::int`,
      correct: sql<number>`count(*) filter (where ${quizAnswers.isCorrect})::int`,
      timeMs: sql<number>`coalesce(sum(${quizAnswers.elapsedMs}) filter (where ${quizAnswers.isCorrect}), 0)::int`,
    })
    .from(quizAnswers)
    .innerJoin(quizQuestions, eq(quizQuestions.id, quizAnswers.questionId))
    .innerJoin(participants, eq(participants.id, quizAnswers.participantId))
    .where(and(eq(quizAnswers.eventId, eventId), eq(quizQuestions.status, "revealed")))
    .groupBy(participants.id)
    .orderBy(desc(sql`sum(${quizAnswers.score})`), desc(sql`count(*) filter (where ${quizAnswers.isCorrect})`), asc(sql`coalesce(sum(${quizAnswers.elapsedMs}) filter (where ${quizAnswers.isCorrect}), 0)`), asc(participants.seq));
  const [{ n }] = await db
    .select({ n: count() })
    .from(quizQuestions)
    .where(and(eq(quizQuestions.eventId, eventId), eq(quizQuestions.status, "revealed")));
  // 同分、同答對數、同總秒數才並列
  const ranked: BoardRow[] = [];
  for (const [i, r] of rows.entries()) {
    const prev = ranked[i - 1];
    const tie = prev && prev.score === r.score && prev.correct === r.correct && prev.timeMs === r.timeMs;
    ranked.push({ ...r, score: Number(r.score), correct: Number(r.correct), timeMs: Number(r.timeMs), rank: tie ? prev.rank : i + 1 });
  }
  return { rows: ranked, byId: new Map(ranked.map((r) => [r.id, r])), revealed: n };
}

export function getBoard(eventId: string) {
  return cached(boardCache, eventId, 2_000, () => computeBoard(eventId));
}

/* ------------------------------------------------------------------ */
/* 作答                                                                */
/* ------------------------------------------------------------------ */

/** 檢查作答內容（伺服器端唯一依據） */
export function validateChoice(q: QuizRow, choice: string[]): string[] {
  const ids = [...new Set(choice)];
  const valid = new Set(q.options.map((o) => o.id));
  if (!ids.length) throw err.bad("請選擇答案", "no_choice");
  if (ids.some((id) => !valid.has(id))) throw err.bad("題目已更新，請重新整理後再作答", "bad_option");
  if (q.kind !== "multi" && ids.length !== 1) throw err.bad("這題只能選一個", "too_many");
  return q.options.filter((o) => ids.includes(o.id)).map((o) => o.id);
}

/* 每台伺服器每題每秒最多推播一次作答人數，湧入時不塞爆即時通道 */
async function announceCount(eventId: string, questionId: string) {
  const now = Date.now();
  if (now - (lastPush.get(questionId) ?? 0) < 1_000) return;
  lastPush.set(questionId, now);
  await publish(eventId, "quiz.updated", { questionId });
}

/**
 * 作答：每人每題一次，送出後不能更改（資料庫唯一約束保證）。
 * 重複送出回傳原本的答案（already），重試安全。回應不含對錯，公布答案後才揭曉。
 */
export async function submitAnswer(event: EventRow, q: QuizRow, participantId: string, choice: string[], now = Date.now()) {
  if (q.status === "draft") throw err.bad("題目尚未開始", "quiz_not_open");
  if (q.status !== "open" || !q.openedAt || (q.closesAt && now > q.closesAt.getTime() + ANSWER_GRACE_MS)) {
    throw err.bad("時間到！這題已停止作答", "quiz_closed");
  }
  if (now < q.openedAt.getTime()) throw err.bad("倒數結束才能作答喔！", "quiz_not_open");
  const picked = validateChoice(q, choice);
  const elapsedMs = Math.min(Math.max(0, now - q.openedAt.getTime()), q.timeLimitSec * 1000);
  const isCorrect = sameChoice(picked, q.correct);
  const db = await getDb();
  const inserted = await db
    .insert(quizAnswers)
    .values({ questionId: q.id, eventId: event.id, participantId, choice: picked, isCorrect, score: scoreFor(q, isCorrect, elapsedMs), elapsedMs })
    .onConflictDoNothing({ target: [quizAnswers.questionId, quizAnswers.participantId] })
    .returning({ id: quizAnswers.id });
  if (!inserted[0]) {
    const [prev] = await db
      .select({ choice: quizAnswers.choice, elapsedMs: quizAnswers.elapsedMs })
      .from(quizAnswers)
      .where(and(eq(quizAnswers.questionId, q.id), eq(quizAnswers.participantId, participantId)));
    return { status: "already" as const, choice: prev?.choice ?? picked, elapsedMs: prev?.elapsedMs ?? elapsedMs };
  }
  tallyCache.delete(q.id);
  await announceCount(event.id, q.id);
  return { status: "created" as const, choice: picked, elapsedMs };
}

/**
 * 修改答案、配分或時間後重新計分（例如主持人發現正解設錯）。
 * 用一條 SQL 完成，公式與 scoreFor 相同。
 */
export async function rescore(q: Pick<QuizRow, "id" | "correct" | "points" | "speedBonus" | "timeLimitSec">) {
  const db = await getDb();
  const limit = q.timeLimitSec * 1000;
  // 正解依選項順序儲存，作答也依選項順序儲存，所以 jsonb 直接比對即可
  const correct = JSON.stringify(q.correct);
  await db
    .update(quizAnswers)
    .set({
      isCorrect: sql`${quizAnswers.choice} = ${correct}::jsonb`,
      score: q.speedBonus
        ? sql`case when ${quizAnswers.choice} = ${correct}::jsonb then round(${q.points} * (1 - least(greatest(${quizAnswers.elapsedMs}, 0), ${limit})::numeric / ${limit} / 2))::int else 0 end`
        : sql`case when ${quizAnswers.choice} = ${correct}::jsonb then ${q.points} else 0 end`,
    })
    .where(eq(quizAnswers.questionId, q.id));
}

export async function answerCount(questionId: string) {
  const db = await getDb();
  const [r] = await db.select({ n: count() }).from(quizAnswers).where(eq(quizAnswers.questionId, questionId));
  return r?.n ?? 0;
}

/* ------------------------------------------------------------------ */
/* 大螢幕                                                              */
/* ------------------------------------------------------------------ */

/** 最快答對的前幾名（公布答案時顯示） */
async function fastest(questionId: string, limit = 3) {
  const db = await getDb();
  return db
    .select({ id: participants.id, name: participants.displayName, avatar: participants.avatar, elapsedMs: quizAnswers.elapsedMs, score: quizAnswers.score })
    .from(quizAnswers)
    .innerJoin(participants, eq(participants.id, quizAnswers.participantId))
    .where(and(eq(quizAnswers.questionId, questionId), eq(quizAnswers.isCorrect, true)))
    .orderBy(asc(quizAnswers.elapsedMs), asc(quizAnswers.answeredAt))
    .limit(limit);
}

export async function quizScreenData(event: EventRow, questionId: string) {
  const q = await getQuestion(event.id, questionId);
  if (!q) return null;
  const now = Date.now();
  const status = quizStatus(q, now);
  const list = await listQuestionsCached(event.id);
  const tally = await getQuizTally(q);
  const revealed = status === "revealed";
  return {
    id: q.id,
    prompt: q.prompt,
    kind: q.kind,
    status,
    number: list.findIndex((x) => x.id === q.id) + 1,
    of: list.length,
    timeLimitSec: q.timeLimitSec,
    points: q.points,
    closesAt: q.closesAt && (status === "open" || status === "ready") ? q.closesAt.getTime() : null,
    /** 預備倒數中：開始作答的時間（大螢幕自行倒數，到點顯示選項） */
    opensAt: status === "ready" && q.openedAt ? q.openedAt.getTime() : null,
    serverTime: now,
    options: q.options,
    answered: tally.total,
    // 公布答案前絕不送出正解與分布
    reveal: revealed ? { correct: q.correct, counts: tally.counts, correctCount: tally.correct, fastest: await fastest(q.id) } : null,
  };
}

export type QuizScreenData = NonNullable<Awaited<ReturnType<typeof quizScreenData>>>;

export async function leaderboardScreenData(event: EventRow, limit = 10) {
  const board = await getBoard(event.id);
  return {
    revealed: board.revealed,
    players: board.rows.length,
    top: board.rows.slice(0, limit).map((r) => ({ id: r.id, name: r.name, avatar: r.avatar, score: r.score, correct: r.correct, rank: r.rank })),
  };
}

export type LeaderboardData = Awaited<ReturnType<typeof leaderboardScreenData>>;

export async function quizSnapshot(event: EventRow, scene: Scene) {
  if (!event.modules.quiz) return { quiz: null, leaderboard: null };
  if (scene.type === "quiz") return { quiz: await quizScreenData(event, scene.questionId), leaderboard: null };
  if (scene.type === "leaderboard") return { quiz: null, leaderboard: await leaderboardScreenData(event) };
  return { quiz: null, leaderboard: null };
}

/* ------------------------------------------------------------------ */
/* 手機                                                                */
/* ------------------------------------------------------------------ */

export async function phoneQuiz(event: EventRow, participantId: string) {
  const now = Date.now();
  const [cur, board] = await Promise.all([currentQuestion(event.id), getBoard(event.id)]);
  const mine = board.byId.get(participantId);
  const me = { score: mine?.score ?? 0, correct: mine?.correct ?? 0, rank: mine?.rank ?? null, players: board.rows.length, revealed: board.revealed };
  if (!cur) return { serverTime: now, current: null, me };
  const { q } = cur;
  const status = quizStatus(q, now);
  const db = await getDb();
  const [ans] = await db
    .select({ choice: quizAnswers.choice, isCorrect: quizAnswers.isCorrect, score: quizAnswers.score, elapsedMs: quizAnswers.elapsedMs })
    .from(quizAnswers)
    .where(and(eq(quizAnswers.questionId, q.id), eq(quizAnswers.participantId, participantId)));
  const revealed = status === "revealed";
  return {
    serverTime: now,
    me,
    current: {
      id: q.id,
      prompt: q.prompt,
      kind: q.kind,
      status,
      number: cur.number,
      of: cur.total,
      timeLimitSec: q.timeLimitSec,
      points: q.points,
      closesAt: q.closesAt && (status === "open" || status === "ready") ? q.closesAt.getTime() : null,
      opensAt: status === "ready" && q.openedAt ? q.openedAt.getTime() : null,
      options: q.options,
      mine: ans ? { choice: ans.choice, elapsedMs: ans.elapsedMs, ...(revealed ? { isCorrect: ans.isCorrect, score: ans.score } : {}) } : null,
      correct: revealed ? q.correct : null,
    },
  };
}

export type PhoneQuiz = Awaited<ReturnType<typeof phoneQuiz>>;

/** 手機首頁徽章：是否有題目正在作答 */
export async function quizLive(eventId: string) {
  const db = await getDb();
  const [r] = await db
    .select({ id: quizQuestions.id })
    .from(quizQuestions)
    .where(and(eq(quizQuestions.eventId, eventId), eq(quizQuestions.status, "open"), sql`(${quizQuestions.closesAt} is null or ${quizQuestions.closesAt} > now())`))
    .limit(1);
  return !!r;
}

/** 有沒有任何作答紀錄（後台判斷能否清除全部成績） */
export async function totalAnswers(eventId: string) {
  const db = await getDb();
  const [r] = await db.select({ n: count() }).from(quizAnswers).where(eq(quizAnswers.eventId, eventId));
  return r?.n ?? 0;
}

/** 後台列表：每題作答人數與答對人數 */
export async function questionStats(questionIds: string[]) {
  if (!questionIds.length) return new Map<string, { total: number; correct: number }>();
  const db = await getDb();
  const rows = await db
    .select({ id: quizAnswers.questionId, total: count(), correct: sql<number>`count(*) filter (where ${quizAnswers.isCorrect})::int` })
    .from(quizAnswers)
    .where(inArray(quizAnswers.questionId, questionIds))
    .groupBy(quizAnswers.questionId);
  return new Map(rows.map((r) => [r.id, { total: r.total, correct: Number(r.correct) }]));
}

