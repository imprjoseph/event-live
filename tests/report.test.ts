import { beforeAll, describe, expect, it } from "vitest";
import { getDb } from "@/db";
import { booths, events, participants, pollOptions, pollVotes, polls, stamps } from "@/db/schema";
import { audit } from "@/lib/audit";
import { decodeCursor, describeAudit, encodeCursor, maskEmail, maskIp } from "@/lib/audit-format";
import { fmtDateTime, tzOffsetMinutes } from "@/lib/tz";
import { auditNames, listAudit } from "@/server/audit-log";
import { getEventById, type EventRow } from "@/server/events";
import { bucketize, eventReport } from "@/server/report";

describe("顯示與格式", () => {
  it("時區格式（+08:00）", () => {
    expect(tzOffsetMinutes("+08:00")).toBe(480);
    expect(tzOffsetMinutes("-05:30")).toBe(-330);
    expect(fmtDateTime(new Date("2026-12-05T11:03:07Z"), 480)).toBe("2026-12-05 19:03:07");
  });

  it("遮蔽 Email 與 IP", () => {
    expect(maskEmail("alice@example.com 與 b@x.tw")).toBe("al***@example.com 與 b***@x.tw");
    expect(maskIp("203.0.113.42")).toBe("203.0.113.*");
    expect(maskIp("2001:db8:1:2::1")).toBe("2001:db8:1:*");
    expect(maskIp(null)).toBe("");
    expect(maskIp("::1")).toBe("本機");
  });

  it("分頁游標可來回轉換，格式錯誤時忽略", () => {
    const at = new Date("2026-12-05T11:00:00.123Z");
    const id = "0b9c6f1e-0000-4000-8000-000000000001";
    expect(decodeCursor(encodeCursor(at, id))).toEqual({ at, id });
    expect(decodeCursor("1_'; drop table")).toBeNull();
    expect(decodeCursor(undefined)).toBeNull();
  });

  it("把 detail 整理成一句話，不顯示 ID 與完整 Email", () => {
    const names = new Map([["11111111-1111-4111-8111-111111111111", "小明 #12"]]);
    expect(describeAudit("draw.revoke", { participantId: "11111111-1111-4111-8111-111111111111", reason: "未到場" }, names)).toBe("小明 #12・原因：未到場");
    expect(describeAudit("draw.run", { prize: "頭獎", poolSize: 120, winners: ["a"], backups: ["b", "c"], poolHash: "abc" })).toBe("「頭獎」 資格 120 人，抽出正取 1 位、備取 2 位");
    expect(describeAudit("event.update", { fields: ["name", "venue", "updatedAt"] })).toBe("修改：名稱、地點");
    expect(describeAudit("scene.change", { scene: { type: "leaderboard" } })).toBe("問答排行榜");
    expect(describeAudit("admin.login_failed", { email: "boss@example.com" })).toBe("帳號 bo***@example.com");
    expect(describeAudit("poll.close", { pollId: "x", votes: 0 })).toBe("0 票");
    expect(describeAudit("quiz.open", { prompt: "台灣最高峰？", seconds: 20, show: true })).toBe("「台灣最高峰？」・20 秒・同步上大螢幕");
  });

  it("簽到時間依跨度自動分組並補 0", () => {
    expect(bucketize([])).toEqual({ minutes: 10, buckets: [] });
    const base = 29_000_000; // 分鐘
    const r = bucketize([
      { m: base + 1, n: 3 },
      { m: base + 7, n: 2 },
      { m: base + 40, n: 5 },
    ]);
    expect(r.minutes).toBe(5);
    expect(r.buckets.reduce((a, b) => a + b.n, 0)).toBe(10);
    expect(r.buckets.length).toBeLessThanOrEqual(36);
    expect(r.buckets.some((b) => b.n === 0)).toBe(true);
    const wide = bucketize([
      { m: base, n: 1 },
      { m: base + 600, n: 1 },
    ]);
    expect(wide.minutes).toBe(30);
  });
});

describe("操作紀錄與活動報表", () => {
  let event: EventRow;
  let pids: string[];

  beforeAll(async () => {
    const d = await getDb();
    const [e] = await d
      .insert(events)
      .values({ code: "t-report", name: "報表測試", mode: "fair", checkinFields: [], screenToken: "x", boothsEnabled: true, modules: { poll: true, quiz: true, draw: false, desk: false } })
      .returning();
    event = (await getEventById(e.id))!;
    const t0 = Date.parse("2026-12-05T10:00:00Z");
    const rows = await d
      .insert(participants)
      .values(Array.from({ length: 6 }, (_, i) => ({ eventId: event.id, identityHash: `rp${i}`, displayName: `R${i}`, avatar: "🐶", seq: i + 1, checkedInAt: new Date(t0 + i * 7 * 60_000) })))
      .returning({ id: participants.id });
    pids = rows.map((r) => r.id);

    const [p] = await d.insert(polls).values({ eventId: event.id, title: "午餐吃什麼", status: "closed" }).returning();
    const [o1, o2] = await d.insert(pollOptions).values([{ pollId: p.id, label: "便當" }, { pollId: p.id, label: "麵" }]).returning();
    await d.insert(pollVotes).values([
      { pollId: p.id, participantId: pids[0], optionIds: [o2.id] },
      { pollId: p.id, participantId: pids[1], optionIds: [o2.id] },
      { pollId: p.id, participantId: pids[2], optionIds: [o1.id] },
    ]);
    await d.insert(polls).values({ eventId: event.id, title: "草稿題", status: "draft" });
    const [b] = await d.insert(booths).values({ eventId: event.id, name: "A 攤", publicCode: "rpA", verifyCode: "1234" }).returning();
    await d.insert(stamps).values([
      { eventId: event.id, boothId: b.id, participantId: pids[2], method: "self" },
      { eventId: event.id, boothId: b.id, participantId: pids[3], method: "self" },
    ]);
  });

  it("報表：簽到、互動人數（不重複）、投票結果，略過草稿", async () => {
    const r = await eventReport(event);
    expect(r.people.registered).toBe(6);
    expect(r.engaged).toBe(4); // 0、1、2 投票，2、3 集章
    expect(r.timeline.buckets.reduce((a, b) => a + b.n, 0)).toBe(6);
    expect(r.polls).toHaveLength(1);
    expect(r.polls[0]).toMatchObject({ title: "午餐吃什麼", votes: 3, top: { label: "麵", n: 2 } });
    expect(r.booths?.totalStamps).toBe(2);
    expect(r.quiz?.questions).toEqual([]);
    expect(r.draw).toBeNull();
    expect(r.reg).toBeNull();
  });

  it("操作紀錄：分類／操作者篩選與分頁不重複不遺漏", async () => {
    const admin = { type: "admin" as const, id: "a1", name: "主持人" };
    for (let i = 0; i < 7; i++) await audit(event.id, admin, i % 2 ? "poll.open" : "quiz.open", { i });
    await audit(event.id, { type: "staff", name: "櫃台" }, "desk.verify", { participantId: pids[4], via: "scan" });
    await audit(event.id, admin, "booth.export_csv", { booths: 1 });
    await audit(null, { type: "system" }, "admin.login_failed", { email: "x@y.z" });

    const all = await listAudit(event.id, { limit: 100 });
    expect(all.rows).toHaveLength(9);
    expect(all.rows.every((r) => r.eventId === event.id)).toBe(true);

    expect((await listAudit(event.id, { category: "poll" })).rows).toHaveLength(3);
    expect((await listAudit(event.id, { category: "export" })).rows.map((r) => r.action)).toEqual(["booth.export_csv"]);
    expect((await listAudit(event.id, { actor: "staff" })).rows.map((r) => r.action)).toEqual(["desk.verify"]);
    expect((await listAudit(null, {})).rows.some((r) => r.action === "admin.login_failed")).toBe(true);

    const seen: string[] = [];
    let cursor: { at: Date; id: string } | null = null;
    for (let page = 0; page < 10; page++) {
      const res: Awaited<ReturnType<typeof listAudit>> = await listAudit(event.id, { limit: 4, cursor });
      seen.push(...res.rows.map((r) => r.id));
      if (!res.hasMore) break;
      const last = res.rows[res.rows.length - 1];
      cursor = { at: last.createdAt, id: last.id };
    }
    expect(seen).toEqual(all.rows.map((r) => r.id));

    const names = await auditNames(event.id, all.rows);
    expect(names.get(pids[4])).toBe("R4 #5");
  });
});
