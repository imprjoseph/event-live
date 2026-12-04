import type { CheckinField } from "@/db/schema";
import { hmac } from "./crypto";

/** 正規化識別欄位：去空白、Email 轉小寫、電話只留數字、全形轉半形 */
export function normalizeValue(type: CheckinField["type"], value: string): string {
  let v = value.normalize("NFKC").trim().replace(/\s+/g, " ");
  if (type === "email") v = v.toLowerCase();
  if (type === "tel") v = normalizePhone(v);
  return v;
}

/** 依活動的 identity 欄位計算不可逆雜湊，用於防重複簽到 */
export function identityHash(eventId: string, fields: CheckinField[], values: Record<string, string>): string {
  const ids = fields.filter((f) => f.identity);
  const keyFields = ids.length ? ids : fields.filter((f) => f.required);
  const parts = keyFields.map((f) => `${f.key}=${normalizeValue(f.type, values[f.key] ?? "").toLowerCase()}`);
  return hmac(`identity:${eventId}:${parts.join("|")}`);
}

/**
 * 電話只留數字，並統一台灣手機格式：
 * +886 912 345 678 → 0912345678；試算表吃掉開頭 0 的 912345678 → 0912345678
 */
export function normalizePhone(value: string): string {
  let d = value.replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("8869")) d = `0${d.slice(3)}`;
  if (d.length === 9 && d.startsWith("9")) d = `0${d}`;
  return d;
}
