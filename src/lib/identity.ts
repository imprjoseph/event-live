import type { CheckinField } from "@/db/schema";
import { hmac } from "./crypto";

/** 正規化識別欄位：去空白、Email 轉小寫、電話只留數字、全形轉半形 */
export function normalizeValue(type: CheckinField["type"], value: string): string {
  let v = value.normalize("NFKC").trim().replace(/\s+/g, " ");
  if (type === "email") v = v.toLowerCase();
  if (type === "tel") v = v.replace(/\D/g, "");
  return v;
}

/** 依活動的 identity 欄位計算不可逆雜湊，用於防重複簽到 */
export function identityHash(eventId: string, fields: CheckinField[], values: Record<string, string>): string {
  const ids = fields.filter((f) => f.identity);
  const keyFields = ids.length ? ids : fields.filter((f) => f.required);
  const parts = keyFields.map((f) => `${f.key}=${normalizeValue(f.type, values[f.key] ?? "").toLowerCase()}`);
  return hmac(`identity:${eventId}:${parts.join("|")}`);
}
