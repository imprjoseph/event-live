import { describe, expect, it } from "vitest";
import type { CheckinField } from "@/db/schema";
import { DEFAULT_CHECKIN_FIELDS, validateCheckinFields } from "@/lib/checkin-validate";
import { identityHash, normalizeValue } from "@/lib/identity";
import { signId, verifySignedId } from "@/lib/crypto";

describe("validateCheckinFields", () => {
  it("缺少必填欄位時回傳該欄位", () => {
    const r = validateCheckinFields(DEFAULT_CHECKIN_FIELDS, { name: "王小明" });
    expect(r).toEqual({ ok: false, field: "employeeId", message: "請填寫員工編號" });
  });

  it("清理前後空白與全形字", () => {
    const r = validateCheckinFields(DEFAULT_CHECKIN_FIELDS, { name: "  王小明 ", employeeId: "Ａ１２３" });
    expect(r).toEqual({ ok: true, values: { name: "王小明", employeeId: "A123" } });
  });

  it("檢查 Email 與手機格式", () => {
    const fields: CheckinField[] = [
      { key: "email", label: "Email", type: "email", required: true },
      { key: "phone", label: "手機", type: "tel", required: false },
    ];
    expect(validateCheckinFields(fields, { email: "bad" }).ok).toBe(false);
    expect(validateCheckinFields(fields, { email: "a@b.co", phone: "123" }).ok).toBe(false);
    expect(validateCheckinFields(fields, { email: "a@b.co", phone: "0912-345-678" }).ok).toBe(true);
  });

  it("忽略非字串輸入", () => {
    const r = validateCheckinFields(DEFAULT_CHECKIN_FIELDS, { name: { $ne: 1 }, employeeId: "A1" });
    expect(r.ok).toBe(false);
  });
});

describe("identityHash（防重複簽到）", () => {
  const eventId = "00000000-0000-0000-0000-000000000001";

  it("大小寫、空白、全形差異視為同一人", () => {
    const a = identityHash(eventId, DEFAULT_CHECKIN_FIELDS, { name: "王小明", employeeId: "a123" });
    const b = identityHash(eventId, DEFAULT_CHECKIN_FIELDS, { name: " 王小明", employeeId: "Ａ123 " });
    expect(a).toBe(b);
  });

  it("不同活動的雜湊不同（避免跨活動比對）", () => {
    const v = { name: "王小明", employeeId: "A123" };
    expect(identityHash(eventId, DEFAULT_CHECKIN_FIELDS, v)).not.toBe(
      identityHash("00000000-0000-0000-0000-000000000002", DEFAULT_CHECKIN_FIELDS, v),
    );
  });

  it("電話只比對數字", () => {
    expect(normalizeValue("tel", "0912-345 678")).toBe("0912345678");
    expect(normalizeValue("email", " A@B.CO ")).toBe("a@b.co");
  });
});

describe("signed token", () => {
  const id = "11111111-2222-3333-4444-555555555555";

  it("可驗證並取回 id", () => {
    const t = signId("participant", id, 1);
    expect(verifySignedId("participant", t, 1)).toBe(id);
  });

  it("版本變更後舊 token 失效", () => {
    const t = signId("participant", id, 1);
    expect(verifySignedId("participant", t, 2)).toBeNull();
  });

  it("不同用途的 token 不可互用", () => {
    const t = signId("staff", id, 1);
    expect(verifySignedId("participant", t, 1)).toBeNull();
  });

  it("竄改簽章或格式錯誤時拒絕", () => {
    const t = signId("participant", id, 1);
    expect(verifySignedId("participant", t.slice(0, -1) + (t.endsWith("A") ? "B" : "A"), 1)).toBeNull();
    expect(verifySignedId("participant", "garbage", 1)).toBeNull();
    expect(verifySignedId("participant", null, 1)).toBeNull();
  });
});
