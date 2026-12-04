import { z } from "zod";
import type { CheckinField } from "@/db/schema";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 依活動設定的簽到欄位動態驗證輸入，回傳清理後的值（純函式，前後端與測試共用） */
export function validateCheckinFields(
  fields: CheckinField[],
  raw: Record<string, unknown>,
): { ok: true; values: Record<string, string> } | { ok: false; field: string; message: string } {
  const values: Record<string, string> = {};
  for (const f of fields) {
    const v = typeof raw[f.key] === "string" ? (raw[f.key] as string).normalize("NFKC").trim() : "";
    if (!v) {
      if (f.required) return { ok: false, field: f.key, message: `請填寫${f.label}` };
      continue;
    }
    if (v.length > 80) return { ok: false, field: f.key, message: `${f.label}太長了` };
    if (f.type === "email" && !EMAIL.test(v)) return { ok: false, field: f.key, message: `${f.label}格式不正確` };
    if (f.type === "tel" && v.replace(/\D/g, "").length < 8) return { ok: false, field: f.key, message: `${f.label}格式不正確` };
    values[f.key] = v;
  }
  return { ok: true, values };
}

export const checkinBodySchema = z.object({
  fields: z.record(z.string(), z.unknown()),
  displayName: z.string().trim().min(1, "請輸入顯示名稱").max(16, "顯示名稱最多 16 字"),
  avatar: z.string().min(1).max(8),
  password: z.string().max(64).optional(),
  /** 從現場報到頁送出時一併帶入的 4 位數報到碼 */
  onsiteCode: z.string().trim().regex(/^\d{4}$/, "請輸入 4 位數字報到碼").optional(),
});

export const DEFAULT_CHECKIN_FIELDS: CheckinField[] = [
  { key: "name", label: "姓名", type: "text", required: true, identity: true, placeholder: "王小明" },
  { key: "employeeId", label: "員工編號", type: "text", required: true, identity: true, placeholder: "A12345" },
];
