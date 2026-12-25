import type { CheckinField } from "@/db/schema";
import { DEFAULT_CHECKIN_FIELDS } from "./checkin-validate";

/** 簽到必填資料的四種組合（用於防止重複簽到） */
export const IDENTITY_MODES = ["name_employee", "name_phone", "name_email", "nickname"] as const;
export type IdentityMode = (typeof IDENTITY_MODES)[number];

export type CheckinOptions = { mode: IdentityMode; org: boolean; title: boolean; email: boolean };

function identityFields(mode: IdentityMode): CheckinField[] {
  switch (mode) {
    case "name_phone":
      return [
        { key: "name", label: "姓名", type: "text", required: true, identity: true, placeholder: "王小明" },
        { key: "phone", label: "手機號碼", type: "tel", required: true, identity: true, placeholder: "0912345678" },
      ];
    case "name_email":
      return [
        { key: "name", label: "姓名", type: "text", required: true, identity: false, placeholder: "王小明" },
        { key: "email", label: "Email", type: "email", required: true, identity: true, placeholder: "you@example.com" },
      ];
    case "nickname":
      return [{ key: "nickname", label: "暱稱", type: "text", required: true, identity: true, placeholder: "小明" }];
    default:
      return DEFAULT_CHECKIN_FIELDS;
  }
}

/** 簽到欄位：識別欄位（必填，用於防重複）＋勾選的選填欄位（單位、職稱、Email） */
export function buildCheckinFields(o: CheckinOptions): CheckinField[] {
  const base = identityFields(o.mode);
  const extra: CheckinField[] = [];
  if (o.org) extra.push({ key: "org", label: "服務單位", type: "text", required: false, identity: false, placeholder: "例如：好日子科技" });
  if (o.title) extra.push({ key: "title", label: "職稱", type: "text", required: false, identity: false, placeholder: "例如：專案經理" });
  if (o.email && o.mode !== "name_email") extra.push({ key: "email", label: "Email", type: "email", required: false, identity: false, placeholder: "you@example.com" });
  return [...base, ...extra];
}

/** 由已儲存的欄位反推設定選項，供活動設定表單顯示目前的選擇 */
export function checkinOptionsOf(fields: CheckinField[]): CheckinOptions {
  const required = (k: string) => fields.some((f) => f.key === k && f.required);
  const optional = (k: string) => fields.some((f) => f.key === k && !f.required);
  const mode: IdentityMode = required("nickname") ? "nickname" : required("phone") ? "name_phone" : required("email") ? "name_email" : "name_employee";
  return { mode, org: optional("org"), title: optional("title"), email: optional("email") };
}

/** 兩組欄位收的資料是否相同（不比較標籤與範例文字） */
export function sameCheckinFields(a: CheckinField[], b: CheckinField[]): boolean {
  const sig = (fs: CheckinField[]) => fs.map((f) => `${f.key}:${f.required}:${!!f.identity}`).sort().join("|");
  return sig(a) === sig(b);
}
