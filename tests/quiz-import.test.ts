import { describe, expect, it } from "vitest";
import { getDb } from "@/db";
import { events } from "@/db/schema";
import { describeAudit } from "@/lib/audit-format";
import { parseQuizImport, quizTemplateCsv } from "@/lib/quiz-import";
import { QUIZ_MAX_QUESTIONS, importQuestions, listQuestions, quizStatus } from "@/server/quiz";

describe("題目批次匯入：解析", () => {
  it("範本本身可以完整匯入", () => {
    const r = parseQuizImport(quizTemplateCsv());
    expect(r.errors).toEqual([]);
    expect(r.questions.map((q) => [q.kind, q.correct, q.timeLimitSec, q.points, q.speedBonus])).toEqual([
      ["single", [1], 20, 1000, true],
      ["multi", [0, 3], 30, 1000, true],
      ["truefalse", [0], 15, 500, false],
    ]);
    expect(r.questions[0].options).toEqual(["🐼 熊貓", "🦊 狐狸", "🐧 企鵝", "🐨 無尾熊"]);
    expect(r.questions[2].options).toEqual([]);
  });

  it("從試算表貼上（tab 分隔），欄位順序不拘，留白用預設值", () => {
    const text = ["正解\t題目\t選項1\t選項2\t選項3", "2\t台灣最高的山？\t雪山\t玉山\t合歡山", "錯\t地球是平的\t\t\t"].join("\n");
    const r = parseQuizImport(text);
    expect(r.errors).toEqual([]);
    expect(r.questions[0]).toMatchObject({ row: 2, prompt: "台灣最高的山？", kind: "single", options: ["雪山", "玉山", "合歡山"], correct: [1], timeLimitSec: 20, points: 1000, speedBonus: true });
    expect(r.questions[1]).toMatchObject({ row: 3, kind: "truefalse", correct: [1] });
  });

  it("正解可用選項文字、多個代號自動判斷為複選、或在選項前加 *", () => {
    const text = [
      "題目,A,B,C,正解,秒數,配分",
      "誰是吉祥物？,熊貓,狐狸,企鵝,狐狸,30秒,500 分",
      "哪些是水果？,蘋果,石頭,香蕉,A、C,,",
      "選一個,*甲,乙,丙,,,",
    ].join("\r\n");
    const r = parseQuizImport(text);
    expect(r.errors).toEqual([]);
    expect(r.questions[0]).toMatchObject({ kind: "single", correct: [1], timeLimitSec: 30, points: 500 });
    expect(r.questions[1]).toMatchObject({ kind: "multi", correct: [0, 2] });
    expect(r.questions[2]).toMatchObject({ kind: "single", options: ["甲", "乙", "丙"], correct: [0] });
  });

  it("逐列回報錯誤，附上試算表列號", () => {
    const text = [
      "題目,題型,選項A,選項B,正解,秒數,配分,速度加成",
      ",單選,a,b,A,,,",
      "只有一個選項,單選,a,,A,,,",
      "正解對不到,單選,a,b,E,,,",
      "單選多正解,單選,a,b,\"A,B\",,,",
      "複選全對,複選,a,b,\"A,B\",,,",
      "秒數怪,單選,a,b,A,25,,",
      "配分怪,單選,a,b,A,,300,",
      "是非沒填對錯,是非,,,,,,",
      "題型怪,填空,a,b,A,,,",
      "選項重複,單選,a,a,A,,,",
      "加成怪,單選,a,b,A,,,也許",
      "沒有正解,單選,a,b,,,,",
      "正常,單選,a,b,B,,,",
    ].join("\n");
    const r = parseQuizImport(text);
    expect(r.questions.map((q) => q.prompt)).toEqual(["正常"]);
    expect(r.errors.map((e) => e.row)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(r.errors[0].reason).toBe("缺少題目");
    expect(r.errors[2].reason).toContain("對不到選項");
    expect(r.errors[5].reason).toContain("10、15、20");
  });

  it("沒有題目欄或超過 100 題時整份拒絕", () => {
    expect(parseQuizImport("問題X,選項A\n你好,a").fatal).toContain("題目");
    const many = ["題目,正解", ...Array.from({ length: 101 }, (_, i) => `第${i}題,對`)].join("\n");
    expect(parseQuizImport(many).fatal).toContain("100");
    expect(parseQuizImport("")).toEqual({ questions: [], errors: [] });
  });

  it("標題可帶全形、括號說明與空白", () => {
    const r = parseQuizImport("題目（必填）, 選項 Ａ ,選項Ｂ,正確答案（填代號）\n一加一？,2,3,A");
    expect(r.errors).toEqual([]);
    expect(r.questions[0]).toMatchObject({ options: ["2", "3"], correct: [0] });
  });
});

describe("題目批次匯入：寫入", () => {
  it("排在現有題目之後、都是準備中，正解對應到選項 ID；超過上限整批不寫入", async () => {
    const d = await getDb();
    const [e] = await d
      .insert(events)
      .values({ code: "t-quiz-import", name: "匯入測試", checkinFields: [], screenToken: "x", modules: { poll: false, quiz: true, draw: false, desk: false } })
      .returning();
    const { questions } = parseQuizImport(quizTemplateCsv());
    expect(await importQuestions(e.id, questions)).toBe(3);
    expect(await importQuestions(e.id, questions.slice(0, 1))).toBe(1);

    const list = await listQuestions(e.id);
    expect(list.map((q) => q.sort)).toEqual([0, 1, 2, 3]);
    expect(list.every((q) => quizStatus(q) === "draft")).toBe(true);
    const [single, multi, tf] = list;
    expect(single.correct).toEqual([single.options[1].id]);
    expect(multi.correct).toEqual([multi.options[0].id, multi.options[3].id]);
    expect(tf).toMatchObject({ kind: "truefalse", correct: ["t"], points: 500, speedBonus: false, timeLimitSec: 15 });

    const tooMany = Array.from({ length: QUIZ_MAX_QUESTIONS - 3 }, () => questions[0]);
    await expect(importQuestions(e.id, tooMany)).rejects.toMatchObject({ status: 400 });
    expect(await listQuestions(e.id)).toHaveLength(4);
  });

  it("操作紀錄說明", () => {
    expect(describeAudit("quiz.import", { count: 12 })).toBe("12 題");
  });
});
