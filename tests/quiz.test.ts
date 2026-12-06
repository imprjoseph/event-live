import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { events, participants, quizAnswers, quizQuestions } from "@/db/schema";
import { parseQuizLines, quizLines } from "@/lib/quiz-options";
import { getEventById, type EventRow } from "@/server/events";
import {
  ANSWER_GRACE_MS,
  getBoard,
  getQuestion,
  getQuizTally,
  invalidateQuiz,
  leaderboardScreenData,
  phoneQuiz,
  quizScreenData,
  quizStatus,
  rescore,
  sameChoice,
  scoreFor,
  submitAnswer,
  validateChoice,
  type QuizRow,
} from "@/server/quiz";

describe("選項解析與計分", () => {
  it("「*」開頭為正解，可轉回編輯文字", () => {
    expect(parseQuizLines("* 台北\n高雄\n\n＊台中")).toEqual([
      { label: "台北", correct: true },
      { label: "高雄", correct: false },
      { label: "台中", correct: true },
    ]);
    expect(quizLines([{ id: "a", label: "台北" }, { id: "b", label: "高雄" }], ["a"])).toBe("* 台北\n高雄");
  });

  it("速度加成：立即答對滿分、最後一秒一半；答錯 0 分", () => {
    const q = { points: 1000, speedBonus: true, timeLimitSec: 20 };
    expect(scoreFor(q, true, 0)).toBe(1000);
    expect(scoreFor(q, true, 10_000)).toBe(750);
    expect(scoreFor(q, true, 20_000)).toBe(500);
    expect(scoreFor(q, true, 99_000)).toBe(500);
    expect(scoreFor(q, false, 0)).toBe(0);
    expect(scoreFor({ ...q, speedBonus: false }, true, 19_000)).toBe(1000);
  });

  it("複選需全對", () => {
    expect(sameChoice(["a", "b"], ["b", "a"])).toBe(true);
    expect(sameChoice(["a"], ["a", "b"])).toBe(false);
  });

  it("倒數到期視為截止，已公布維持已公布", () => {
    const t = 1_800_000_000_000;
    expect(quizStatus({ status: "open", closesAt: new Date(t + 1) }, t)).toBe("open");
    expect(quizStatus({ status: "open", closesAt: new Date(t) }, t)).toBe("closed");
    expect(quizStatus({ status: "revealed", closesAt: new Date(t - 5) }, t)).toBe("revealed");
  });

  it("出題時間在未來為預備倒數；提前截止仍視為截止", () => {
    const t = 1_800_000_000_000;
    expect(quizStatus({ status: "open", openedAt: new Date(t + 5_000), closesAt: new Date(t + 25_000) }, t)).toBe("ready");
    expect(quizStatus({ status: "open", openedAt: new Date(t), closesAt: new Date(t + 20_000) }, t)).toBe("open");
    expect(quizStatus({ status: "open", openedAt: new Date(t + 5_000), closesAt: new Date(t) }, t)).toBe("closed");
  });
});

describe("問答流程", () => {
  let event: EventRow;
  let pids: string[];
  const db = () => getDb();

  // 「目前題目」依出題時間排序；連續建立的題目可能落在同一毫秒，所以每題至少晚 1 毫秒
  let lastOpened = 0;
  async function makeQuestion(values: Partial<typeof quizQuestions.$inferInsert> = {}): Promise<QuizRow> {
    const d = await db();
    const now = Math.max(Date.now(), lastOpened + 1);
    lastOpened = now;
    const [q] = await d
      .insert(quizQuestions)
      .values({
        eventId: event.id,
        prompt: "測試題",
        options: [
          { id: "a", label: "A" },
          { id: "b", label: "B" },
          { id: "c", label: "C" },
        ],
        correct: ["b"],
        status: "open",
        openedAt: new Date(now),
        closesAt: new Date(now + 20_000),
        timeLimitSec: 20,
        points: 1000,
        ...values,
      })
      .returning();
    invalidateQuiz(event.id);
    return q;
  }

  beforeAll(async () => {
    const d = await db();
    const [e] = await d
      .insert(events)
      .values({ code: "t-quiz", name: "問答測試", mode: "gala", checkinFields: [], screenToken: "x", modules: { poll: false, quiz: true, draw: false, desk: false } })
      .returning();
    event = (await getEventById(e.id))!;
    const rows = await d
      .insert(participants)
      .values(Array.from({ length: 5 }, (_, i) => ({ eventId: event.id, identityHash: `qz${i}`, displayName: `Q${i}`, avatar: "🐱", seq: i + 1 })))
      .returning({ id: participants.id });
    pids = rows.map((r) => r.id);
  });

  it("檢查作答內容", async () => {
    const q = await makeQuestion();
    expect(() => validateChoice(q, [])).toThrow("請選擇答案");
    expect(() => validateChoice(q, ["z"])).toThrow("重新整理");
    expect(() => validateChoice(q, ["a", "b"])).toThrow("只能選一個");
    const m = await makeQuestion({ kind: "multi", correct: ["a", "c"] });
    expect(validateChoice(m, ["c", "a", "c"])).toEqual(["a", "c"]);
  });

  it("每人每題一次；重複送出回傳原答案；回應不含對錯；伺服器計時計分", async () => {
    const q = await makeQuestion();
    const t0 = q.openedAt!.getTime();
    const r1 = await submitAnswer(event, q, pids[0], ["b"], t0 + 4_000);
    expect(r1).toEqual({ status: "created", choice: ["b"], elapsedMs: 4_000 });
    expect(r1).not.toHaveProperty("isCorrect");
    const r2 = await submitAnswer(event, q, pids[0], ["a"], t0 + 5_000);
    expect(r2.status).toBe("already");
    expect(r2.choice).toEqual(["b"]);
    // 同時送出多次只記一筆
    await Promise.all(Array.from({ length: 5 }, () => submitAnswer(event, q, pids[1], ["a"], t0 + 1_000)));
    const d = await db();
    const rows = await d.select().from(quizAnswers).where(eq(quizAnswers.questionId, q.id));
    expect(rows).toHaveLength(2);
    const mine = rows.find((r) => r.participantId === pids[0])!;
    expect(mine).toMatchObject({ isCorrect: true, score: 900, elapsedMs: 4_000 });
    expect(rows.find((r) => r.participantId === pids[1])).toMatchObject({ isCorrect: false, score: 0 });
  });

  it("預備倒數中拒絕作答，倒數結束後從 0 秒開始計時", async () => {
    const opensAt = Date.now() + 10_000;
    const q = await makeQuestion({ openedAt: new Date(opensAt), closesAt: new Date(opensAt + 20_000) });
    await expect(submitAnswer(event, q, pids[0], ["b"], opensAt - 1)).rejects.toThrow("倒數結束");
    const r = await submitAnswer(event, q, pids[0], ["b"], opensAt + 2_000);
    expect(r).toMatchObject({ status: "created", elapsedMs: 2_000 });
    // 與後台截止相同：截止與出題時間都拉回現在，之後出的題目才會是「目前題目」
    const now = new Date();
    await (await db()).update(quizQuestions).set({ status: "closed", openedAt: now, closesAt: now }).where(eq(quizQuestions.id, q.id));
    invalidateQuiz(event.id);
  });

  it("尚未開始、截止（含寬限）後拒絕作答", async () => {
    const draft = await makeQuestion({ status: "draft", openedAt: null, closesAt: null });
    await expect(submitAnswer(event, draft, pids[0], ["b"])).rejects.toThrow("尚未開始");
    const q = await makeQuestion();
    const end = q.closesAt!.getTime();
    // 寬限內仍接受，且耗時以題目時限為上限
    const late = await submitAnswer(event, q, pids[0], ["b"], end + ANSWER_GRACE_MS - 1);
    expect(late.elapsedMs).toBe(20_000);
    await expect(submitAnswer(event, q, pids[1], ["b"], end + ANSWER_GRACE_MS + 1)).rejects.toThrow("時間到");
    const revealed = await makeQuestion({ status: "revealed" });
    await expect(submitAnswer(event, revealed, pids[0], ["b"])).rejects.toThrow("時間到");
  });

  it("公布前大螢幕與手機都拿不到正解；公布後才有對錯與分布", async () => {
    const q = await makeQuestion();
    await submitAnswer(event, q, pids[2], ["b"], q.openedAt!.getTime() + 2_000);
    await submitAnswer(event, q, pids[3], ["c"], q.openedAt!.getTime() + 3_000);
    const screen = (await quizScreenData(event, q.id))!;
    expect(screen.reveal).toBeNull();
    expect(JSON.stringify(screen)).not.toContain("correct");
    const phone = await phoneQuiz(event, pids[2]);
    expect(phone.current?.id).toBe(q.id);
    expect(phone.current?.correct).toBeNull();
    expect(phone.current?.mine).toEqual({ choice: ["b"], elapsedMs: 2_000 });

    const d = await db();
    await d.update(quizQuestions).set({ status: "revealed" }).where(eq(quizQuestions.id, q.id));
    invalidateQuiz(event.id, q.id);
    const after = (await quizScreenData(event, q.id))!;
    expect(after.reveal).toMatchObject({ correct: ["b"], counts: { b: 1, c: 1 }, correctCount: 1 });
    expect(after.reveal!.fastest[0].id).toBe(pids[2]);
    const phone2 = await phoneQuiz(event, pids[2]);
    expect(phone2.current?.correct).toEqual(["b"]);
    expect(phone2.current?.mine).toMatchObject({ isCorrect: true, score: 950 });
  });

  it("排行榜只計已公布的題目，同分依答對數與速度排序", async () => {
    const d = await db();
    // 新活動，避免前面測試的資料干擾
    const [e] = await d
      .insert(events)
      .values({ code: "t-quiz2", name: "排行測試", mode: "gala", checkinFields: [], screenToken: "y", modules: { poll: false, quiz: true, draw: false, desk: false } })
      .returning();
    const ev = (await getEventById(e.id))!;
    const ps = (
      await d
        .insert(participants)
        .values(["甲", "乙", "丙"].map((n, i) => ({ eventId: ev.id, identityHash: `lb${i}`, displayName: n, avatar: "🐻", seq: i + 1 })))
        .returning({ id: participants.id })
    ).map((r) => r.id);
    const mk = async (status: "open" | "revealed") => {
      const now = Date.now();
      const [q] = await d
        .insert(quizQuestions)
        .values({ eventId: ev.id, prompt: "x", options: [{ id: "a", label: "A" }, { id: "b", label: "B" }], correct: ["a"], status: "open", openedAt: new Date(now), closesAt: new Date(now + 20_000), points: 1000 })
        .returning();
      return { q, finish: () => d.update(quizQuestions).set({ status }).where(eq(quizQuestions.id, q.id)) };
    };
    const one = await mk("revealed");
    const t = one.q.openedAt!.getTime();
    await submitAnswer(ev, one.q, ps[0], ["a"], t + 10_000); // 750
    await submitAnswer(ev, one.q, ps[1], ["a"], t + 0); // 1000
    await submitAnswer(ev, one.q, ps[2], ["b"], t + 0); // 0
    await one.finish();
    const two = await mk("open"); // 尚未公布：不計入
    await submitAnswer(ev, two.q, ps[0], ["a"], two.q.openedAt!.getTime());
    invalidateQuiz(ev.id);

    const board = await getBoard(ev.id);
    expect(board.revealed).toBe(1);
    expect(board.rows.map((r) => [r.name, r.score, r.rank])).toEqual([
      ["乙", 1000, 1],
      ["甲", 750, 2],
      ["丙", 0, 3],
    ]);
    const lb = await leaderboardScreenData(ev);
    expect(lb.players).toBe(3);
    expect(lb.top[0]).not.toHaveProperty("seq");
    const me = await phoneQuiz(ev, ps[0]);
    expect(me.me).toMatchObject({ score: 750, rank: 2, players: 3 });
  });

  it("修改正解後重新計分（與即時計分公式相同）", async () => {
    const q = await makeQuestion({ correct: ["a"] });
    const t = q.openedAt!.getTime();
    await submitAnswer(event, q, pids[0], ["b"], t + 4_000);
    await submitAnswer(event, q, pids[1], ["a"], t + 7_300);
    const d = await db();
    const [fixed] = await d.update(quizQuestions).set({ correct: ["b"] }).where(eq(quizQuestions.id, q.id)).returning();
    await rescore(fixed);
    const rows = await d.select().from(quizAnswers).where(eq(quizAnswers.questionId, q.id));
    expect(rows.find((r) => r.participantId === pids[0])).toMatchObject({ isCorrect: true, score: scoreFor(fixed, true, 4_000) });
    expect(rows.find((r) => r.participantId === pids[1])).toMatchObject({ isCorrect: false, score: 0 });
    // 關掉速度加成
    const [flat] = await d.update(quizQuestions).set({ speedBonus: false, correct: ["a"] }).where(eq(quizQuestions.id, q.id)).returning();
    await rescore(flat);
    const r2 = await d.select().from(quizAnswers).where(eq(quizAnswers.questionId, q.id));
    expect(r2.find((r) => r.participantId === pids[1])).toMatchObject({ isCorrect: true, score: 1000 });
    expect((await getQuestion(event.id, q.id))?.speedBonus).toBe(false);
    invalidateQuiz(event.id, q.id);
    expect((await getQuizTally(q)).correct).toBe(1);
  });
});
