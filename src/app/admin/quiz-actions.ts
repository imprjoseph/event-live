"use server";

import { revalidatePath } from "next/cache";
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { eventState, quizAnswers, quizQuestions, type QuizOption, type Scene } from "@/db/schema";
import { audit } from "@/lib/audit";
import { requireEventRole } from "@/lib/auth";
import { ApiError, clientIp } from "@/lib/http";
import { IMPORT_MAX_CHARS, parseQuizImport } from "@/lib/quiz-import";
import { POINTS, QUIZ_MAX_OPTIONS, TIME_LIMITS, optionId, parseQuizLines } from "@/lib/quiz-options";
import { publish } from "@/lib/realtime";
import { getEventById, getState, invalidateStateCache } from "@/server/events";
import { READY_MS, TRUE_FALSE, answerCount, getQuestion, importQuestions, invalidateQuiz, quizStatus, rescore } from "@/server/quiz";
import type { FormState } from "./actions";

function fail(e: unknown): FormState {
  if (e instanceof ApiError) return { error: e.message };
  if (e instanceof z.ZodError) return { error: e.issues[0]?.message ?? "輸入格式錯誤" };
  console.error(e);
  return { error: "系統忙碌中，請稍後再試" };
}

const actor = (a: { id: string; name: string }) => ({ type: "admin" as const, id: a.id, name: a.name });
const refresh = (eventId: string) => {
  revalidatePath(`/admin/events/${eventId}/quiz`);
  revalidatePath(`/admin/events/${eventId}`);
};

async function loadEvent(eventId: string) {
  const event = await getEventById(eventId);
  if (!event) throw new ApiError(404, "not_found", "找不到活動");
  if (!event.modules.quiz) throw new ApiError(400, "quiz_disabled", "此活動未開啟問答模組，請先到活動設定勾選「搶答問答」");
  return event;
}

async function loadQuestion(eventId: string, id: string) {
  const q = await getQuestion(eventId, id);
  if (!q) throw new ApiError(404, "not_found", "找不到這一題");
  return q;
}

const formSchema = z
  .object({
    prompt: z.string().trim().min(1, "請輸入題目").max(120, "題目最多 120 字"),
    kind: z.enum(["single", "multi", "truefalse"]),
    options: z.string().max(2000).default(""),
    tf: z.enum(["t", "f"]).default("t"),
    timeLimitSec: z.coerce.number().int().refine((n) => (TIME_LIMITS as readonly number[]).includes(n), "請選擇作答時間"),
    points: z.coerce.number().int().refine((n) => (POINTS as readonly number[]).includes(n), "請選擇配分"),
    speedBonus: z.literal("on").optional(),
    sort: z.coerce.number().int().min(0).max(999).default(0),
  })
  .transform((v) => ({ ...v, lines: v.kind === "truefalse" ? [] : parseQuizLines(v.options) }))
  .superRefine((v, ctx) => {
    if (v.kind === "truefalse") return;
    const n = v.lines.length;
    const right = v.lines.filter((l) => l.correct).length;
    if (n < 2) ctx.addIssue({ code: "custom", message: "請至少輸入 2 個選項（一行一個）" });
    if (n > QUIZ_MAX_OPTIONS) ctx.addIssue({ code: "custom", message: `選項最多 ${QUIZ_MAX_OPTIONS} 個` });
    if (v.lines.some((l) => !l.label || l.label.length > 40)) ctx.addIssue({ code: "custom", message: "每個選項 1–40 字" });
    if (new Set(v.lines.map((l) => l.label)).size !== n) ctx.addIssue({ code: "custom", message: "選項不能重複" });
    if (right === 0) ctx.addIssue({ code: "custom", message: "請在正確答案前面加上「*」" });
    if (v.kind === "single" && right > 1) ctx.addIssue({ code: "custom", message: "單選題只能有一個正確答案；多個正解請改用複選" });
    if (v.kind === "multi" && right === n) ctx.addIssue({ code: "custom", message: "複選題不能每個選項都是正解" });
  });

type QuizInput = z.infer<typeof formSchema>;

/** 依輸入產生選項與正解；傳入既有選項時沿用其 ID（已作答的答案才對得上） */
function build(input: QuizInput, keep?: QuizOption[]): { options: QuizOption[]; correct: string[] } {
  if (input.kind === "truefalse") return { options: TRUE_FALSE, correct: [input.tf] };
  const options = input.lines.map((l, i) => ({ id: keep?.[i]?.id ?? optionId(), label: l.label }));
  return { options, correct: options.filter((_, i) => input.lines[i].correct).map((o) => o.id) };
}

function values(input: QuizInput) {
  return { prompt: input.prompt, kind: input.kind, timeLimitSec: input.timeLimitSec, points: input.points, speedBonus: input.speedBonus === "on", sort: input.sort };
}

/** 題目狀態改變：手機（版本號）與大螢幕都要更新 */
async function announce(eventId: string, questionId: string, opts: { leaderboard?: boolean } = {}) {
  invalidateQuiz(eventId, questionId);
  invalidateStateCache(eventId);
  await publish(eventId, "quiz.updated", { questionId }, { bumpVersion: true });
  if (opts.leaderboard) await publish(eventId, "leaderboard.updated", {});
}

async function setScene(eventId: string, scene: Scene) {
  const db = await getDb();
  await db.update(eventState).set({ scene }).where(eq(eventState.eventId, eventId));
  await publish(eventId, "scene.changed", { scene }, { bumpVersion: true });
}

/* ------------------------------ 題目 ------------------------------ */

export async function createQuestionAction(eventId: string, _: FormState, form: FormData): Promise<FormState> {
  try {
    const { admin } = await requireEventRole(eventId, "admin");
    await loadEvent(eventId);
    const input = formSchema.parse(Object.fromEntries(form));
    const db = await getDb();
    const [row] = await db
      .insert(quizQuestions)
      .values({ eventId, ...values(input), ...build(input) })
      .returning({ id: quizQuestions.id });
    await audit(eventId, actor(admin), "quiz.create", { questionId: row.id, prompt: input.prompt }, await clientIp());
    invalidateQuiz(eventId);
    refresh(eventId);
    return { ok: `已新增「${input.prompt}」` };
  } catch (e) {
    return fail(e);
  }
}

export type ImportState = { error?: string; ok?: string; details?: string[] } | undefined;

/**
 * 批次匯入題目（從試算表貼上或上傳 CSV）。前端已先預覽，伺服器仍重新解析與驗證；
 * 只要有一列有問題就整批不匯入，避免只匯入一半。
 */
export async function importQuestionsAction(eventId: string, _: ImportState, form: FormData): Promise<ImportState> {
  try {
    const { admin } = await requireEventRole(eventId, "admin");
    await loadEvent(eventId);
    const text = form.get("table");
    if (typeof text !== "string" || !text.trim()) return { error: "請貼上題目或選擇 CSV 檔" };
    if (text.length > IMPORT_MAX_CHARS) return { error: "內容太長，請分批匯入（每次最多 100 題）" };
    const r = parseQuizImport(text);
    if (r.fatal) return { error: r.fatal };
    if (r.errors.length) return { error: `有 ${r.errors.length} 列需要修正，這次沒有匯入任何題目`, details: r.errors.slice(0, 20).map((e) => `第 ${e.row} 列：${e.reason}`) };
    if (r.questions.length === 0) return { error: "沒有可匯入的題目" };
    const n = await importQuestions(eventId, r.questions);
    await audit(eventId, actor(admin), "quiz.import", { count: n }, await clientIp());
    invalidateQuiz(eventId);
    refresh(eventId);
    return { ok: `已匯入 ${n} 題，都在「準備中」，可以逐題檢查後再出題` };
  } catch (e) {
    return fail(e);
  }
}

/**
 * 編輯：已有人作答時不能改題型或增減選項，但可以修改文字、正解、配分與時間——
 * 改了正解或配分會自動重新計分（例如發現答案設錯）。作答中不能編輯。
 */
export async function updateQuestionAction(eventId: string, questionId: string, _: FormState, form: FormData): Promise<FormState> {
  try {
    const { admin } = await requireEventRole(eventId, "admin");
    await loadEvent(eventId);
    const q = await loadQuestion(eventId, questionId);
    if (quizStatus(q) === "open" || quizStatus(q) === "ready") return { error: "作答進行中不能編輯，請先截止" };
    const input = formSchema.parse(Object.fromEntries(form));
    const answers = await answerCount(questionId);
    const sameShape = input.kind === q.kind && (input.kind === "truefalse" || input.lines.length === q.options.length);
    if (answers > 0 && !sameShape) return { error: `已有 ${answers} 人作答，不能更改題型或增減選項；請先「清除作答」` };
    const next = { ...values(input), ...build(input, sameShape ? q.options : undefined) };
    const db = await getDb();
    const [saved] = await db
      .update(quizQuestions)
      .set(next)
      .where(and(eq(quizQuestions.id, questionId), eq(quizQuestions.eventId, eventId)))
      .returning();
    const scoring =
      JSON.stringify(next.correct) !== JSON.stringify(q.correct) || next.points !== q.points || next.timeLimitSec !== q.timeLimitSec || next.speedBonus !== q.speedBonus;
    if (answers > 0 && scoring) await rescore(saved);
    await audit(eventId, actor(admin), "quiz.update", { questionId, prompt: input.prompt, rescored: answers > 0 && scoring }, await clientIp());
    await announce(eventId, questionId, { leaderboard: q.status === "revealed" && scoring });
    refresh(eventId);
    return { ok: answers > 0 && scoring ? `已儲存，並重新計算 ${answers} 人的分數` : "已儲存" };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteQuestionAction(eventId: string, questionId: string) {
  const { admin } = await requireEventRole(eventId, "admin");
  const q = await loadQuestion(eventId, questionId);
  const answers = await answerCount(questionId);
  const db = await getDb();
  await db.delete(quizQuestions).where(and(eq(quizQuestions.id, questionId), eq(quizQuestions.eventId, eventId)));
  const state = await getState(eventId);
  if (state.scene.type === "quiz" && state.scene.questionId === questionId) await setScene(eventId, { type: "idle" });
  await audit(eventId, actor(admin), "quiz.delete", { questionId, prompt: q.prompt, answers }, await clientIp());
  await announce(eventId, questionId, { leaderboard: q.status === "revealed" });
  refresh(eventId);
}

/* ------------------------------ 主持人操作 ------------------------------ */

/** 截止其他還在作答中的題目（一次只進行一題） */
/**
 * 截止／公布時把截止時間拉回現在；預備倒數中就被停止的題目，出題時間也拉回現在，
 * 避免它的（未來的）出題時間比下一題晚，被誤認為「目前題目」。
 */
const stopNow = {
  closesAt: sql`least(coalesce(${quizQuestions.closesAt}, now()), now())`,
  openedAt: sql`least(${quizQuestions.openedAt}, now())`,
};

async function closeOthers(eventId: string, exceptId: string) {
  const db = await getDb();
  const rows = await db
    .update(quizQuestions)
    .set({ status: "closed", ...stopNow })
    .where(and(eq(quizQuestions.eventId, eventId), eq(quizQuestions.status, "open"), sql`${quizQuestions.id} <> ${exceptId}`))
    .returning({ id: quizQuestions.id });
  for (const r of rows) invalidateQuiz(eventId, r.id);
}

/** 出題：開始倒數（依題目設定的秒數），預設同時切到大螢幕 */
export async function openQuestionAction(eventId: string, questionId: string, opts: { show: boolean }): Promise<FormState> {
  try {
    const { admin } = await requireEventRole(eventId, "host");
    await loadEvent(eventId);
    const q = await loadQuestion(eventId, questionId);
    if (q.status !== "draft") return { error: "這題已出過；要重出請先「清除作答」" };
    const show = z.boolean().parse(opts.show);
    await closeOthers(eventId, questionId);
    // 手機只在大螢幕是問答／排行榜時快速輪詢；從其他畫面出題時先預備倒數，讓全場手機都跟上
    const { scene } = await getState(eventId);
    const phonesReady = scene.type === "quiz" || scene.type === "leaderboard";
    const now = new Date();
    const openAt = new Date(now.getTime() + (phonesReady ? 0 : READY_MS));
    const db = await getDb();
    // 只有仍在準備中的題目才會被開啟，連按兩次不會重設倒數
    const opened = await db
      .update(quizQuestions)
      .set({ status: "open", openedAt: openAt, closesAt: new Date(openAt.getTime() + q.timeLimitSec * 1000) })
      .where(and(eq(quizQuestions.id, questionId), eq(quizQuestions.status, "draft")))
      .returning({ id: quizQuestions.id });
    if (!opened[0]) return { error: "這題已出過" };
    if (show) await setScene(eventId, { type: "quiz", questionId });
    await announce(eventId, questionId);
    await audit(eventId, actor(admin), "quiz.open", { questionId, seconds: q.timeLimitSec, show, ...(phonesReady ? {} : { readySec: READY_MS / 1000 }) }, await clientIp());
    refresh(eventId);
    return { ok: phonesReady ? `開始作答，${q.timeLimitSec} 秒後截止` : `預備倒數 ${READY_MS / 1000} 秒後開始作答（${q.timeLimitSec} 秒）` };
  } catch (e) {
    return fail(e);
  }
}

export async function closeQuestionAction(eventId: string, questionId: string): Promise<FormState> {
  try {
    const { admin } = await requireEventRole(eventId, "host");
    await loadQuestion(eventId, questionId);
    const db = await getDb();
    await db
      .update(quizQuestions)
      .set({ status: "closed", ...stopNow })
      .where(and(eq(quizQuestions.id, questionId), eq(quizQuestions.status, "open")));
    await announce(eventId, questionId);
    await audit(eventId, actor(admin), "quiz.close", { questionId, answers: await answerCount(questionId) }, await clientIp());
    refresh(eventId);
    return { ok: "已截止" };
  } catch (e) {
    return fail(e);
  }
}

/** 公布答案：大螢幕顯示正解與分布，手機顯示對錯與得分，排行榜納入這題 */
export async function revealQuestionAction(eventId: string, questionId: string): Promise<FormState> {
  try {
    const { admin } = await requireEventRole(eventId, "host");
    const q = await loadQuestion(eventId, questionId);
    if (q.status === "draft") return { error: "這題還沒出題" };
    const db = await getDb();
    await db
      .update(quizQuestions)
      .set({ status: "revealed", ...stopNow })
      .where(eq(quizQuestions.id, questionId));
    await announce(eventId, questionId, { leaderboard: true });
    await audit(eventId, actor(admin), "quiz.reveal", { questionId, answers: await answerCount(questionId) }, await clientIp());
    refresh(eventId);
    return { ok: "已公布答案" };
  } catch (e) {
    return fail(e);
  }
}

export async function showQuestionAction(eventId: string, questionId: string): Promise<FormState> {
  try {
    const { admin } = await requireEventRole(eventId, "host");
    await loadEvent(eventId);
    const q = await loadQuestion(eventId, questionId);
    if (q.status === "draft") return { error: "請先按「出題」，避免題目提早曝光" };
    await setScene(eventId, { type: "quiz", questionId });
    await audit(eventId, actor(admin), "scene.change", { scene: { type: "quiz", questionId } });
    refresh(eventId);
    return { ok: "已上大螢幕" };
  } catch (e) {
    return fail(e);
  }
}

export async function showLeaderboardAction(eventId: string): Promise<FormState> {
  try {
    const { admin } = await requireEventRole(eventId, "host");
    await loadEvent(eventId);
    await setScene(eventId, { type: "leaderboard" });
    await audit(eventId, actor(admin), "scene.change", { scene: { type: "leaderboard" } });
    refresh(eventId);
    return { ok: "排行榜已上大螢幕" };
  } catch (e) {
    return fail(e);
  }
}

/** 清除這題的作答並回到準備中（例如彩排後）。不可復原 */
export async function resetQuestionAction(eventId: string, questionId: string) {
  const { admin } = await requireEventRole(eventId, "admin");
  const q = await loadQuestion(eventId, questionId);
  const db = await getDb();
  const removed = await db.delete(quizAnswers).where(eq(quizAnswers.questionId, questionId)).returning({ id: quizAnswers.id });
  await db.update(quizQuestions).set({ status: "draft", openedAt: null, closesAt: null }).where(eq(quizQuestions.id, questionId));
  await announce(eventId, questionId, { leaderboard: true });
  await audit(eventId, actor(admin), "quiz.reset", { questionId, prompt: q.prompt, answers: removed.length }, await clientIp());
  refresh(eventId);
}

/** 清除全部作答與成績，所有題目回到準備中（彩排結束、正式開始前）。不可復原 */
export async function resetAllQuizAction(eventId: string) {
  const { admin } = await requireEventRole(eventId, "admin");
  await loadEvent(eventId);
  const db = await getDb();
  const removed = await db.delete(quizAnswers).where(eq(quizAnswers.eventId, eventId)).returning({ id: quizAnswers.id });
  await db.update(quizQuestions).set({ status: "draft", openedAt: null, closesAt: null }).where(eq(quizQuestions.eventId, eventId));
  invalidateQuiz(eventId);
  const state = await getState(eventId);
  if (state.scene.type === "quiz") await setScene(eventId, { type: "idle" });
  invalidateStateCache(eventId);
  await publish(eventId, "leaderboard.updated", {}, { bumpVersion: true });
  await audit(eventId, actor(admin), "quiz.reset_all", { answers: removed.length }, await clientIp());
  refresh(eventId);
}

/** 調整順序：與相鄰題目交換 */
export async function moveQuestionAction(eventId: string, questionId: string, dir: -1 | 1) {
  await requireEventRole(eventId, "admin");
  const db = await getDb();
  const list = await db
    .select({ id: quizQuestions.id })
    .from(quizQuestions)
    .where(eq(quizQuestions.eventId, eventId))
    .orderBy(asc(quizQuestions.sort), asc(quizQuestions.createdAt));
  const i = list.findIndex((p) => p.id === questionId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  await db.transaction(async (tx) => {
    for (const [k, p] of list.entries()) await tx.update(quizQuestions).set({ sort: k }).where(eq(quizQuestions.id, p.id));
  });
  invalidateQuiz(eventId);
  refresh(eventId);
}
