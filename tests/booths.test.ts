import { describe, expect, it } from "vitest";
import { toCsv } from "@/lib/csv";
import { effectiveGoal } from "@/server/booths";

describe("toCsv", () => {
  it("加上 BOM、CRLF，並正確跳脫逗號與引號", () => {
    const out = toCsv([
      ["攤位", "參觀人數"],
      ['AI "機器人", 體驗', 12],
    ]);
    expect(out.startsWith("﻿")).toBe(true);
    expect(out).toBe('﻿攤位,參觀人數\r\n"AI ""機器人"", 體驗",12\r\n');
  });

  it("防止 Excel 公式注入", () => {
    const out = toCsv([["=HYPERLINK(\"x\")", "+1", "-2", "@cmd", 5, -3]]);
    expect(out).toContain(`"'=HYPERLINK(""x"")"`);
    expect(out).toContain("'+1,'-2,'@cmd,5,-3");
  });
});

describe("effectiveGoal", () => {
  it("攤位數少於設定章數時以攤位數為準", () => {
    expect(effectiveGoal(5, 3)).toBe(3);
    expect(effectiveGoal(3, 8)).toBe(3);
    expect(effectiveGoal(3, 0)).toBe(3);
  });
});

describe("工作人員代為集章", () => {
  it("專屬連結：簽章正確才有效，重新產生後舊連結失效", async () => {
    const { getDb } = await import("@/db");
    const { booths, events } = await import("@/db/schema");
    const { eq } = await import("drizzle-orm");
    const { boothStaffKey, getBoothByStaffKey } = await import("@/server/booths");
    const d = await getDb();
    const [e] = await d.insert(events).values({ code: "t-staffkey", name: "連結測試", checkinFields: [], screenToken: "x", boothsEnabled: true }).returning();
    const [b] = await d.insert(booths).values({ eventId: e.id, name: "A 攤", publicCode: "tskey1", verifyCode: "1234" }).returning();
    const key = boothStaffKey(b);
    expect((await getBoothByStaffKey(key))?.id).toBe(b.id);
    expect(await getBoothByStaffKey(key.slice(0, -1) + (key.endsWith("A") ? "B" : "A"))).toBeNull();
    expect(await getBoothByStaffKey("not-a-key")).toBeNull();
    const [b2] = await d.update(booths).set({ staffKeyVersion: b.staffKeyVersion + 1 }).where(eq(booths.id, b.id)).returning();
    expect(await getBoothByStaffKey(key)).toBeNull();
    expect((await getBoothByStaffKey(boothStaffKey(b2)))?.id).toBe(b.id);
  });

  it("只用暱稱或序號搜尋，不回傳個資；蓋章一攤一次並判斷集滿", async () => {
    const { getDb } = await import("@/db");
    const { booths, events, participants, stamps } = await import("@/db/schema");
    const { eq } = await import("drizzle-orm");
    const { awardStamp, staffSearch } = await import("@/server/booths");
    const d = await getDb();
    const [e] = await d.insert(events).values({ code: "t-staffstamp", name: "代集章", checkinFields: [], screenToken: "x", boothsEnabled: true, stampGoal: 2 }).returning();
    const [b1, b2, b3] = await d
      .insert(booths)
      .values(["甲", "乙", "丙"].map((n, i) => ({ eventId: e.id, name: n, publicCode: `tss${i}`, verifyCode: "1234", verifyMode: "staff" as const })))
      .returning();
    const [p] = await d
      .insert(participants)
      .values({ eventId: e.id, identityHash: "ss1", displayName: "小熊", avatar: "🐻", seq: 7, fields: { name: "王大明", phone: "0912345678" } })
      .returning();

    expect(await staffSearch(e.id, b1.id, "王大明")).toEqual([]); // 不查真實姓名
    expect(await staffSearch(e.id, b1.id, "5678")).toEqual([]); // 不查手機
    const [hit] = await staffSearch(e.id, b1.id, "No.007");
    expect(hit).toEqual({ id: p.id, displayName: "小熊", avatar: "🐻", seq: 7, stamped: false, count: 0 });
    expect((await staffSearch(e.id, b1.id, "小熊")).map((g) => g.id)).toEqual([p.id]);

    const ev = { id: e.id, stampGoal: e.stampGoal };
    expect(await awardStamp(ev, b1.id, p.id, "staff")).toMatchObject({ stamped: true, count: 1, goal: 2, completedNow: false });
    expect(await awardStamp(ev, b1.id, p.id, "staff")).toMatchObject({ stamped: false, already: true, count: 1 });
    expect(await awardStamp(ev, b2.id, p.id, "staff")).toMatchObject({ stamped: true, count: 2, completedNow: true });
    expect(await awardStamp(ev, b3.id, p.id, "staff")).toMatchObject({ stamped: true, count: 3, completedNow: false });
    expect((await staffSearch(e.id, b1.id, "7"))[0]).toMatchObject({ stamped: true, count: 3 });
    const rows = await d.select().from(stamps).where(eq(stamps.participantId, p.id));
    expect(rows.every((s) => s.method === "staff")).toBe(true);
  });

  it("操作紀錄說明", async () => {
    const { describeAudit } = await import("@/lib/audit-format");
    const names = new Map([["p1", "小熊"]]);
    expect(describeAudit("booth.staff_stamp", { participantId: "p1", via: "scan" }, names)).toBe("小熊・掃描集章 QR");
  });
});
