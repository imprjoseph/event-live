import type { QuizOption } from "@/db/schema";

export const QUIZ_MAX_OPTIONS = 6;
export const TIME_LIMITS = [10, 15, 20, 30, 45, 60, 90, 120] as const;
export const POINTS = [100, 500, 1000, 2000] as const;

/** 選項 ID：8 碼小寫英數，只在同一題內需唯一 */
export function optionId() {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 8);
}

/**
 * 解析後台輸入的選項（一行一個，開頭加「*」代表正確答案）：
 *   * 台北 101
 *   高雄 85 大樓
 */
export function parseQuizLines(text: string): { label: string; correct: boolean }[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const correct = /^[*＊✅]/.test(l);
      return { label: correct ? l.replace(/^[*＊✅]\s*/, "").trim() : l, correct };
    });
}

/** 轉回後台編輯用的文字 */
export function quizLines(options: QuizOption[], correct: string[]) {
  return options.map((o) => `${correct.includes(o.id) ? "* " : ""}${o.label}`).join("\n");
}
