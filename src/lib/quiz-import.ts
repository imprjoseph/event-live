/**
 * 搶答題目批次匯入（純函式，前端預覽與伺服器驗證共用）。
 *
 * 第一列是標題，依名稱辨識欄位（順序不拘）：
 *   題目 | 題型 | 選項A … 選項F | 正解 | 秒數 | 配分 | 速度加成
 * - 題型可留白：正解填「對／錯」且沒有選項 → 是非題；正解有多個 → 複選；否則單選
 * - 正解可填選項代號（A、B,C）、選項編號（1、2）或選項文字；也可以在選項前面加「*」
 * - 秒數、配分、速度加成留白時用預設值（20 秒、1000 分、有速度加成）
 */
import { parseCsv, toCsv } from "./csv";
import { POINTS, QUIZ_MAX_OPTIONS, TIME_LIMITS } from "./quiz-options";

export const IMPORT_MAX_QUESTIONS = 100;
export const IMPORT_MAX_CHARS = 200_000;
const DEFAULT_TIME = 20;
const DEFAULT_POINTS = 1000;

export type ImportKind = "single" | "multi" | "truefalse";

export type ImportedQuestion = {
  /** 試算表上的列號（標題為第 1 列） */
  row: number;
  prompt: string;
  kind: ImportKind;
  /** 選擇題的選項文字；是非題為空陣列 */
  options: string[];
  /** 選擇題：正解在 options 中的索引；是非題：[0] 代表對、[1] 代表錯 */
  correct: number[];
  timeLimitSec: number;
  points: number;
  speedBonus: boolean;
};

export type QuizImportResult = {
  questions: ImportedQuestion[];
  errors: { row: number; reason: string }[];
  /** 整份無法辨識時的說明（例如找不到「題目」欄） */
  fatal?: string;
};

const LETTERS = "ABCDEF";
const CN_NUM = "一二三四五六";

const norm = (h: string) =>
  h
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[（(][^）)]*[）)]/g, "")
    .replace(/[\s_:：*＊?？]/g, "");

const HEADERS: Record<"prompt" | "kind" | "correct" | "time" | "points" | "bonus", string[]> = {
  prompt: ["題目", "問題", "題幹", "question", "prompt"],
  kind: ["題型", "類型", "type", "kind"],
  correct: ["正解", "答案", "正確答案", "解答", "answer", "correct"],
  time: ["秒數", "作答秒數", "作答時間", "時間", "時限", "seconds", "time"],
  points: ["配分", "分數", "points", "score"],
  bonus: ["速度加成", "加成", "speedbonus", "bonus"],
};

/** 選項欄：選項A、選項1、選項一、A、option1… 回傳 0–5，不是選項欄回傳 -1 */
function optionColumn(h: string): number {
  const m = norm(h).match(/^(?:選項|option|opt)?([a-f1-6一二三四五六])$/);
  if (!m) return -1;
  const c = m[1];
  if (/[1-6]/.test(c)) return Number(c) - 1;
  if (CN_NUM.includes(c)) return CN_NUM.indexOf(c);
  return LETTERS.indexOf(c.toUpperCase());
}

const TRUE_WORDS = ["對", "o", "○", "⭕", "是", "t", "true", "yes", "v", "✓", "✔", "正確", "y"];
const FALSE_WORDS = ["錯", "x", "×", "❌", "✗", "否", "f", "false", "no", "不對", "錯誤", "n"];
const tfValue = (v: string): 0 | 1 | null => {
  const s = norm(v);
  if (TRUE_WORDS.includes(s)) return 0;
  if (FALSE_WORDS.includes(s)) return 1;
  return null;
};

function kindValue(v: string): ImportKind | null | undefined {
  const s = norm(v);
  if (!s) return undefined;
  if (["單選", "單選題", "single", "選擇", "選擇題"].includes(s)) return "single";
  if (["複選", "複選題", "多選", "多選題", "multi", "multiple"].includes(s)) return "multi";
  if (["是非", "是非題", "對錯", "對錯題", "truefalse", "tf", "判斷"].includes(s)) return "truefalse";
  return null;
}

function yesNo(v: string): boolean | null {
  const s = norm(v);
  if (!s) return true;
  if (["是", "有", "開", "y", "yes", "true", "1", "v", "o", "✓", "⭕"].includes(s)) return true;
  if (["否", "無", "沒有", "關", "n", "no", "false", "0", "x", "❌"].includes(s)) return false;
  return null;
}

/** 解析數字欄位：「20」「20秒」「20s」「1,000 分」 */
function numberValue(v: string): number | null {
  const s = v.normalize("NFKC").replace(/[,\s]/g, "").replace(/(秒|s|sec|分|pts?)$/i, "");
  return /^\d+$/.test(s) ? Number(s) : null;
}

/** 正解欄：A、B,C、A、C、1;3、或選項文字（可用 , 、 ; ／ / 分隔） */
function correctFromCell(v: string, labels: string[]): number[] | null {
  const raw = v.trim();
  if (!raw) return [];
  const whole = labels.findIndex((l) => l === raw);
  if (whole >= 0) return [whole];
  const parts = raw.split(/[,，、;；/／\s]+/).filter(Boolean);
  const out: number[] = [];
  for (const part of parts) {
    const p = part.normalize("NFKC"); // 全形 Ａ、１ 也算代號
    let i = -1;
    if (/^[a-f]$/i.test(p)) i = LETTERS.indexOf(p.toUpperCase());
    else if (/^[1-6]$/.test(p)) i = Number(p) - 1;
    else i = labels.findIndex((l) => l === part);
    if (i < 0 || i >= labels.length) return null;
    if (!out.includes(i)) out.push(i);
  }
  return out.sort((a, b) => a - b);
}

/** 自動判斷分隔符號：有 tab 就是從試算表貼上的 */
export function splitTable(text: string): string[][] {
  const s = text.replace(/^﻿/, "");
  const first = s.split(/\r?\n/, 1)[0] ?? "";
  return parseCsv(s, first.includes("\t") ? "\t" : ",");
}

export function parseQuizImport(text: string): QuizImportResult {
  if (text.length > IMPORT_MAX_CHARS) return { questions: [], errors: [], fatal: "內容太長，請分批匯入（每次最多 100 題）" };
  const table = splitTable(text);
  if (table.length === 0) return { questions: [], errors: [] };
  const headers = table[0];
  const hs = headers.map(norm);
  const col = (key: keyof typeof HEADERS) => {
    const aliases = HEADERS[key].map(norm);
    return hs.findIndex((h) => aliases.includes(h));
  };
  const idx = { prompt: col("prompt"), kind: col("kind"), correct: col("correct"), time: col("time"), points: col("points"), bonus: col("bonus") };
  if (idx.prompt < 0) return { questions: [], errors: [], fatal: "第一列要是標題，且要有「題目」欄（可以先下載範本）" };
  const optCols: number[] = [];
  headers.forEach((h, i) => {
    const o = optionColumn(h);
    if (o >= 0 && optCols[o] === undefined) optCols[o] = i;
  });

  const rows = table.slice(1);
  if (rows.length > IMPORT_MAX_QUESTIONS) return { questions: [], errors: [], fatal: `一次最多匯入 ${IMPORT_MAX_QUESTIONS} 題，這份有 ${rows.length} 題，請分批匯入` };

  const out: QuizImportResult = { questions: [], errors: [] };
  // 內容保留原字元（全形標點、emoji），只有比對代號與數字時才正規化
  const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");

  rows.forEach((r, n) => {
    const row = n + 2;
    const bad = (reason: string) => void out.errors.push({ row, reason });
    const prompt = cell(r, idx.prompt).replace(/\s+/g, " ");
    if (!prompt) return bad("缺少題目");
    if (prompt.length > 120) return bad("題目最多 120 字");

    // 選項：依欄位順序收集非空白的格子；開頭的「*」代表正解
    const opts: { label: string; star: boolean }[] = [];
    for (let o = 0; o < QUIZ_MAX_OPTIONS; o++) {
      const c = optCols[o];
      if (c === undefined) continue;
      const v = cell(r, c);
      if (!v) continue;
      const star = /^[*＊✅]/.test(v);
      opts.push({ label: (star ? v.replace(/^[*＊✅]\s*/, "") : v).replace(/\s+/g, " "), star });
    }
    const labels = opts.map((o) => o.label);

    const kindCell = cell(r, idx.kind);
    const declared = kindValue(kindCell);
    if (declared === null) return bad(`看不懂題型「${kindCell}」，請填單選、複選或是非`);
    const correctCell = cell(r, idx.correct);

    let kind: ImportKind;
    let correct: number[];
    const tf = tfValue(correctCell);
    if (declared === "truefalse" || (declared === undefined && opts.length === 0 && tf !== null)) {
      if (tf === null) return bad("是非題的正解請填「對」或「錯」");
      kind = "truefalse";
      correct = [tf];
    } else {
      if (opts.length < 2) return bad("至少要 2 個選項");
      if (labels.some((l) => l.length > 40)) return bad("每個選項最多 40 字");
      if (new Set(labels).size !== labels.length) return bad("選項不能重複");
      const fromCell = correctFromCell(correctCell, labels);
      if (fromCell === null) return bad(`正解「${correctCell}」對不到選項，請填 A–${LETTERS[labels.length - 1]} 或選項文字`);
      const starred = opts.flatMap((o, i) => (o.star ? [i] : []));
      correct = fromCell.length ? fromCell : starred;
      if (correct.length === 0) return bad("缺少正解：請在「正解」欄填 A、B…，或在正確選項前加「*」");
      kind = declared ?? (correct.length > 1 ? "multi" : "single");
      if (kind === "single" && correct.length > 1) return bad("單選題只能有一個正解；多個正解請把題型改成複選");
      if (kind === "multi" && correct.length === labels.length) return bad("複選題不能每個選項都是正解");
    }

    const timeCell = cell(r, idx.time);
    const timeLimitSec = timeCell ? numberValue(timeCell) : DEFAULT_TIME;
    if (timeLimitSec === null || !(TIME_LIMITS as readonly number[]).includes(timeLimitSec)) return bad(`秒數請填 ${TIME_LIMITS.join("、")} 其中之一`);
    const pointsCell = cell(r, idx.points);
    const points = pointsCell ? numberValue(pointsCell) : DEFAULT_POINTS;
    if (points === null || !(POINTS as readonly number[]).includes(points)) return bad(`配分請填 ${POINTS.join("、")} 其中之一`);
    const speedBonus = yesNo(cell(r, idx.bonus));
    if (speedBonus === null) return bad("速度加成請填「是」或「否」");

    out.questions.push({ row, prompt, kind, options: kind === "truefalse" ? [] : labels, correct, timeLimitSec, points, speedBonus });
  });
  return out;
}

/** 範本：三種題型各一題 */
export function quizTemplateCsv(): string {
  return toCsv([
    ["題目", "題型", "選項A", "選項B", "選項C", "選項D", "正解", "秒數", "配分", "速度加成"],
    ["公司今年的吉祥物是哪一種動物？", "單選", "🐼 熊貓", "🦊 狐狸", "🐧 企鵝", "🐨 無尾熊", "B", 20, 1000, "是"],
    ["下列哪些是我們今年新開的據點？", "複選", "台中", "高雄", "花蓮", "台南", "A,D", 30, 1000, "是"],
    ["尾牙抽獎的頭獎是 iPhone。", "是非", "", "", "", "", "對", 15, 500, "否"],
  ]);
}

export const KIND_LABEL: Record<ImportKind, string> = { single: "單選", multi: "複選", truefalse: "是非" };
