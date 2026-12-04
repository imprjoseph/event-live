import type { CheckinField } from "@/db/schema";
import { normalizePhone } from "./identity";

/**
 * 報名資料欄位對應：依試算表／CSV 的標題列自動辨識。
 * 先找完全相同的名稱，再找「包含」的名稱（例如「您的手機號碼（必填）」）。
 */
const ALIASES: Record<string, string[]> = {
  name: ["姓名", "名字", "中文姓名", "真實姓名", "報名者姓名", "name", "fullname"],
  phone: ["手機", "手機號碼", "行動電話", "手機電話", "聯絡手機", "電話", "聯絡電話", "phone", "mobile", "cellphone"],
  email: ["email", "e-mail", "電子郵件", "電子郵件地址", "電子信箱", "信箱", "emailaddress", "mail"],
  org: ["單位", "服務單位", "任職單位", "公司", "公司名稱", "服務機關", "機關", "機關名稱", "學校", "organization", "company"],
  title: ["職稱", "職位", "職務", "title", "jobtitle", "position"],
  employeeId: ["員工編號", "員編", "工號", "employeeid"],
  nickname: ["暱稱", "nickname"],
};

/** 不應被「包含」比對誤認的標題（例如緊急聯絡人電話） */
const EXCLUDE = /緊急|聯絡人|代理人|主管|推薦/;

const norm = (h: string) =>
  h
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[（(][^）)]*[）)]/g, "")
    .replace(/[\s_:：*＊?？]/g, "");

export function mapHeaders(headers: string[], keys: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  const hs = headers.map(norm);
  for (const key of keys) {
    const aliases = (ALIASES[key] ?? [key]).map(norm);
    let idx = hs.findIndex((h) => aliases.includes(h));
    if (idx < 0) idx = hs.findIndex((h, i) => !EXCLUDE.test(headers[i]) && aliases.some((a) => a.length >= 2 && h.includes(a)));
    if (idx >= 0 && !Object.values(out).includes(idx)) out[key] = idx;
  }
  return out;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type ImportRow = { row: number; values: Record<string, string> };
export type ImportResult = { rows: ImportRow[]; errors: { row: number; reason: string }[]; mapped: Record<string, string>; missing: string[] };

/**
 * 把標題列＋資料列轉成報名資料。只保留活動簽到欄位中有的項目（不多收個資）。
 * row 為試算表上的列號（標題為第 1 列）。
 */
export function mapRegistrationRows(fields: CheckinField[], headers: string[], rows: string[][], firstRow = 2): ImportResult {
  const keys = fields.map((f) => f.key);
  const idx = mapHeaders(headers, keys);
  const required = fields.filter((f) => f.required || f.identity);
  const missing = required.filter((f) => idx[f.key] === undefined).map((f) => f.label);
  const mapped = Object.fromEntries(Object.entries(idx).map(([k, i]) => [k, headers[i]]));
  const out: ImportResult = { rows: [], errors: [], mapped, missing };
  if (missing.length) return out;

  rows.forEach((r, i) => {
    const rowNo = firstRow + i;
    const values: Record<string, string> = {};
    for (const f of fields) {
      const col = idx[f.key];
      if (col === undefined) continue;
      let v = (r[col] ?? "").normalize("NFKC").trim().replace(/\s+/g, " ");
      if (!v) continue;
      if (f.type === "tel") v = normalizePhone(v);
      if (f.type === "email") v = v.toLowerCase();
      values[f.key] = v.slice(0, 80);
    }
    if (Object.keys(values).length === 0) return; // 空白列
    const lack = required.find((f) => !values[f.key]);
    if (lack) return void out.errors.push({ row: rowNo, reason: `缺少${lack.label}` });
    const bad = fields.find((f) => values[f.key] && ((f.type === "email" && !EMAIL.test(values[f.key])) || (f.type === "tel" && values[f.key].length < 8)));
    if (bad) {
      if (bad.required || bad.identity) return void out.errors.push({ row: rowNo, reason: `${bad.label}格式不正確` });
      delete values[bad.key]; // 選填欄位格式錯誤：略過該欄，不擋整列
    }
    out.rows.push({ row: rowNo, values });
  });
  return out;
}
