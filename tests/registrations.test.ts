import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { events, participants, registrations, type CheckinField } from "@/db/schema";
import { parseCsv, toCsv } from "@/lib/csv";
import { identityHash, normalizePhone } from "@/lib/identity";
import { MailError, classifySmtpError, type MailInput } from "@/lib/mailer";
import { mapHeaders, mapRegistrationRows } from "@/lib/registration-import";
import { buildReminderEmail, isReminderDay } from "@/lib/reminder-email";
import { getEventById, type EventRow } from "@/server/events";
import { ensureParticipant, getRegistration, linkRegistration, parseTicketCode, regStats, ticketCode, upsertRegistrations } from "@/server/registrations";
import { resetReminder, sendReminders } from "@/server/reminders";

process.env.APP_URL = "https://hilive.test";

const FIELDS: CheckinField[] = [
  { key: "name", label: "姓名", type: "text", required: true, identity: true },
  { key: "phone", label: "手機號碼", type: "tel", required: true, identity: true },
  { key: "org", label: "服務單位", type: "text", required: false, identity: false },
  { key: "email", label: "Email", type: "email", required: false, identity: false },
];

describe("匯入對應", () => {
  it("手機號碼正規化", () => {
    expect(normalizePhone("+886 912-345-678")).toBe("0912345678");
    expect(normalizePhone("912345678")).toBe("0912345678");
    expect(normalizePhone("0912 345 678")).toBe("0912345678");
  });

  it("標題列對應：同義字、精確優先、排除緊急聯絡人", () => {
    const m = mapHeaders(["時間戳記", "緊急聯絡人電話", "聯絡電話", "中文姓名", "電子郵件地址", "公司名稱"], ["name", "phone", "email", "org"]);
    expect(m).toEqual({ name: 3, phone: 2, email: 4, org: 5 });
  });

  it("轉換資料列：缺必填、格式錯、重複列會回報列號", () => {
    const r = mapRegistrationRows(
      FIELDS,
      ["姓名", "手機", "Email"],
      [
        ["王小明", "0912-345-678", "a@example.com"],
        ["", "0912000000", ""],
        ["李小華", "123", ""],
        ["王小明", "0912345678", "b@example.com"],
        ["", "", ""],
      ],
    );
    expect(r.missing).toEqual([]);
    expect(r.rows.map((x) => x.row)).toContain(2);
    expect(r.rows[0].values).toMatchObject({ name: "王小明", phone: "0912345678", email: "a@example.com" });
    expect(r.errors.map((e) => e.row)).toEqual(expect.arrayContaining([3, 4]));
    expect(r.errors.some((e) => e.row === 6)).toBe(false); // 空白列略過
  });

  it("缺少身分欄位時回報", () => {
    expect(mapRegistrationRows(FIELDS, ["名字", "公司"], []).missing).toContain("手機號碼");
  });

  it("CSV：BOM、引號、換行、CRLF 往返", () => {
    const rows = [["姓名", "備註"], ["王, 小明", '說"好"\n第二行'], ["李", ""]];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
    expect(parseCsv("﻿姓名,手機\r\n王,0912\r\n")).toEqual([["姓名", "手機"], ["王", "0912"]]);
  });
});

describe("個人報到 QR", () => {
  const id = "3f2a1c4e-0000-4000-8000-1234567890ab";
  it("往返與防竄改", () => {
    const code = ticketCode(id);
    expect(code).toMatch(/^HL2\./);
    expect(parseTicketCode(code)).toBe(id);
    expect(parseTicketCode(`https://x.test/e/abc/t/${code}`)).toBe(id);
    expect(parseTicketCode(code.slice(0, -1) + (code.endsWith("A") ? "B" : "A"))).toBeNull();
    expect(parseTicketCode(code.replace(id, "3f2a1c4e-0000-4000-8000-1234567890ac"))).toBeNull();
    expect(code).not.toMatch(/王|09\d{8}/);
  });
});

describe("提醒信內容", () => {
  it("跳脫 HTML 並包含 QR 與票券連結", () => {
    const m = buildReminderEmail({
      eventName: "<script>alert(1)</script>",
      themeColor: "red;background:url(x)",
      name: '王"小明',
      note: "<b>停車</b>",
      ticketUrl: "https://hilive.test/e/a/t/HL2.x",
      qrUrl: "https://hilive.test/api/t/HL2.x",
      onsite: true,
      startsAt: new Date("2026-12-10T01:30:00Z"),
    });
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("&lt;script&gt;");
    expect(m.html).toContain("&lt;b&gt;停車");
    expect(m.html).not.toContain("url(x)");
    expect(m.html).toContain("https://hilive.test/api/t/HL2.x");
    expect(m.text).toContain("https://hilive.test/e/a/t/HL2.x");
    expect(m.subject).toContain("<script>"); // 主旨是純文字
  });

  it("寄送日以台灣日期判斷", () => {
    const start = new Date("2026-12-10T01:30:00Z"); // 台灣 12/10 09:30
    expect(isReminderDay(start, 1, new Date("2026-12-09T01:00:00Z"))).toBe(true);
    expect(isReminderDay(start, 1, new Date("2026-12-08T17:00:00Z"))).toBe(true); // 台灣 12/9 01:00
    expect(isReminderDay(start, 1, new Date("2026-12-08T15:00:00Z"))).toBe(false); // 台灣 12/8 23:00
    expect(isReminderDay(start, 2, new Date("2026-12-08T01:00:00Z"))).toBe(true);
    expect(isReminderDay(start, 0, new Date("2026-12-10T02:00:00Z"))).toBe(false); // 已開始
  });

  it("SMTP 錯誤分類", () => {
    expect(classifySmtpError({ responseCode: 550, response: "550 5.4.5 Daily user sending limit exceeded" })).toMatchObject({ kind: "account", cooldownSec: 86400 });
    expect(classifySmtpError({ responseCode: 535, response: "535-5.7.8 Username and Password not accepted" })).toMatchObject({ kind: "account", cooldownSec: 3600 });
    expect(classifySmtpError({ responseCode: 550, response: "550 5.1.1 The email account that you tried to reach does not exist" })).toEqual({ kind: "recipient" });
    expect(classifySmtpError({ code: "ETIMEDOUT", message: "timeout" })).toMatchObject({ kind: "account", cooldownSec: 900 });
  });
});

describe("報名資料庫流程", () => {
  let event: EventRow;
  const row = (r: number, values: Record<string, string>) => ({ row: r, values });

  beforeAll(async () => {
    const db = await getDb();
    const [e] = await db
      .insert(events)
      .values({
        code: "t-reg",
        name: "報名測試",
        mode: "forum",
        checkinFields: FIELDS,
        screenToken: "x",
        regToken: "tok",
        modules: { poll: false, quiz: false, draw: false, desk: true, reg: true },
      })
      .returning();
    event = (await getEventById(e.id))!;
  });

  it("重複匯入同一人只會有一筆，並更新資料", async () => {
    const a = await upsertRegistrations(
      event,
      [row(2, { name: "王小明", phone: "0912345678", email: "wang@example.com" }), row(3, { name: "李小華", phone: "0922000111" })],
      "sheet",
    );
    expect(a).toMatchObject({ inserted: 2, updated: 0 });
    const b = await upsertRegistrations(event, [row(2, { name: "王小明", phone: "0912345678", email: "wang2@example.com", org: "好日子" })], "csv");
    expect(b).toMatchObject({ inserted: 0, updated: 1 });
    const db = await getDb();
    const rows = await db.select().from(registrations).where(eq(registrations.eventId, event.id));
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.fields.name === "王小明")?.fields).toMatchObject({ email: "wang2@example.com", org: "好日子" });
  });

  it("掃個人 QR 建立參與者；再掃一次不重複建立", async () => {
    const db = await getDb();
    const [reg] = await db.select().from(registrations).where(eq(registrations.identityHash, identityHash(event.id, FIELDS, { name: "李小華", phone: "0922000111" })));
    const first = await ensureParticipant(event, reg);
    expect(first.created).toBe(true);
    expect(first.participant.seq).toBe(1);
    const again = await ensureParticipant(event, (await getRegistration(event.id, reg.id))!);
    expect(again.created).toBe(false);
    expect(again.participant.id).toBe(first.participant.id);
    expect((await getRegistration(event.id, reg.id))?.participantId).toBe(first.participant.id);
  });

  it("本人先用手機簽到，再連結報名資料（參與者填的值優先）", async () => {
    const db = await getDb();
    const values = { name: "陳大文", phone: "0933000222", org: "現場填的" };
    const h = identityHash(event.id, FIELDS, values);
    await upsertRegistrations(event, [row(5, { ...values, org: "報名填的", email: "chen@example.com" })], "sheet");
    const [p] = await db.insert(participants).values({ eventId: event.id, identityHash: h, displayName: "大文", avatar: "🐶", fields: values }).returning();
    await linkRegistration(event.id, p.id, h);
    const [after] = await db.select().from(participants).where(eq(participants.id, p.id));
    expect(after.fields).toMatchObject({ org: "現場填的", email: "chen@example.com" });
    const [reg] = await db.select().from(registrations).where(eq(registrations.identityHash, h));
    expect(reg.participantId).toBe(p.id);
  });

  it("提醒信：只寄有 Email 的人、不重複寄、收件錯誤不再重試", async () => {
    const sent: MailInput[] = [];
    const send = async (m: MailInput) => {
      if (m.to === "chen@example.com") throw new MailError("收件地址不存在", "recipient");
      sent.push(m);
      return { via: "acct1@example.com" };
    };
    const [r1, r2] = await Promise.all([sendReminders(event, { send }), sendReminders(event, { send })]);
    expect(r1.sent + r2.sent).toBe(1);
    expect(r1.failed + r2.failed).toBe(1);
    expect(sent.map((m) => m.to)).toEqual(["wang2@example.com"]);
    expect(sent[0].html).toContain("https://hilive.test/api/t/HL2.");

    const r3 = await sendReminders(event, { send });
    expect(r3).toMatchObject({ sent: 0, failed: 0, remaining: 0 });
    expect(await regStats(event.id)).toMatchObject({ total: 3, withEmail: 2, sent: 1, failed: 1, checkedIn: 2 });

    // 手動「重寄」後會再寄一次
    const db = await getDb();
    const [wang] = await db.select().from(registrations).where(eq(registrations.identityHash, identityHash(event.id, FIELDS, { name: "王小明", phone: "0912345678" })));
    await resetReminder(event.id, wang.id);
    const r4 = await sendReminders(event, { send });
    expect(r4.sent).toBe(1);
    expect(sent).toHaveLength(2);
  });

  it("所有寄信帳號都無法使用時暫停，未寄的保留", async () => {
    const db = await getDb();
    await upsertRegistrations(event, [row(9, { name: "周小周", phone: "0955000333", email: "zhou@example.com" })], "csv");
    const r = await sendReminders(event, {
      send: async () => {
        throw new MailError("所有寄信帳號目前都無法寄送", "unavailable");
      },
    });
    expect(r.sent).toBe(0);
    expect(r.stopped).toBeTruthy();
    const [z] = await db.select().from(registrations).where(eq(registrations.identityHash, identityHash(event.id, FIELDS, { name: "周小周", phone: "0955000333" })));
    expect(z.reminderSentAt).toBeNull();
    expect(z.reminderClaimedAt).toBeNull();
  });

  it("暫時性錯誤：同一輪只試一次，10 分鐘後的下一輪再重試", async () => {
    const db = await getDb();
    await upsertRegistrations(event, [row(10, { name: "吳暫時", phone: "0966000444", email: "wu@example.com" })], "csv");
    let calls = 0;
    const flaky = async (m: MailInput) => {
      if (m.to === "wu@example.com") {
        calls++;
        throw new Error("socket hang up");
      }
      return { via: "acct1@example.com" };
    };
    const r = await sendReminders(event, { send: flaky });
    expect(calls).toBe(1);
    expect(r.failed).toBe(1);
    expect(await sendReminders(event, { send: flaky })).toMatchObject({ sent: 0, failed: 0 });
    const h = identityHash(event.id, FIELDS, { name: "吳暫時", phone: "0966000444" });
    await db.update(registrations).set({ reminderClaimedAt: new Date(Date.now() - 11 * 60_000) }).where(eq(registrations.identityHash, h));
    const ok = await sendReminders(event, { send: async () => ({ via: "acct1@example.com" }) });
    expect(ok.sent).toBeGreaterThanOrEqual(1);
    const [w] = await db.select().from(registrations).where(eq(registrations.identityHash, h));
    expect(w.reminderSentAt).not.toBeNull();
    expect(w.reminderError).toBeNull();
  });
});
