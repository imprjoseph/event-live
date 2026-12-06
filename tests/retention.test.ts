import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import {
  adminSessions,
  adminUsers,
  auditLogs,
  drawResults,
  draws,
  events,
  participants,
  pollOptions,
  pollVotes,
  polls,
  prizes,
  registrations,
  roster,
} from "@/db/schema";
import { describeAudit } from "@/lib/audit-format";
import { retentionStatus } from "@/lib/retention";
import { getEventById } from "@/server/events";
import { SELF_CHECKIN } from "@/server/onsite";
import { insertParticipant } from "@/server/participants";
import { upsertRegistrations } from "@/server/registrations";
import { STAFF_PLACEHOLDER, anonymizeEvent, dueEvents, runRetention } from "@/server/retention";

const DAY = 86400_000;

describe("保留期限", () => {
  const now = new Date("2026-12-06T00:00:00Z");
  it("沒有結束時間不會自動清除；到期前 7 天開始提醒；已清除顯示清除時間", () => {
    expect(retentionStatus({ endsAt: null, retentionDays: 90, anonymizedAt: null }, now)).toEqual({ kind: "no_end" });
    expect(retentionStatus({ endsAt: new Date(now.getTime() - 60 * DAY), retentionDays: 90, anonymizedAt: null }, now)).toMatchObject({ kind: "scheduled", daysLeft: 30, warn: false });
    expect(retentionStatus({ endsAt: new Date(now.getTime() - 85 * DAY), retentionDays: 90, anonymizedAt: null }, now)).toMatchObject({ kind: "scheduled", daysLeft: 5, warn: true });
    expect(retentionStatus({ endsAt: new Date(now.getTime() - 91 * DAY), retentionDays: 90, anonymizedAt: null }, now)).toMatchObject({ kind: "due" });
    expect(retentionStatus({ endsAt: null, retentionDays: 90, anonymizedAt: now }, now)).toEqual({ kind: "done", at: now });
  });

  it("操作紀錄說明", () => {
    expect(describeAudit("event.anonymize", { auto: true, participants: 12, registrations: 30 })).toBe("到期自動清除・12 位參與者、30 筆報名資料");
    expect(describeAudit("event.retention", { from: 90, to: 30 })).toBe("活動結束後 90 天 → 30 天");
  });
});

describe("清除個資", () => {
  let eventId: string;
  let pids: string[];

  beforeAll(async () => {
    const d = await getDb();
    const [e] = await d
      .insert(events)
      .values({ code: "t-retention", name: "保留測試", checkinFields: [], screenToken: "x", endsAt: new Date(Date.now() - 100 * DAY), regToken: "secret" })
      .returning();
    eventId = e.id;
    const ps = await d
      .insert(participants)
      .values([
        { eventId, identityHash: "h1", displayName: "王小明", avatar: "🐶", seq: 1, fields: { name: "王小明", phone: "0912345678" }, verifiedAt: new Date(), verifiedBy: SELF_CHECKIN },
        { eventId, identityHash: "h2", displayName: "李小華", avatar: "🐱", seq: 2, fields: { name: "李小華" }, verifiedAt: new Date(), verifiedBy: "櫃台阿美" },
      ])
      .returning();
    pids = ps.map((p) => p.id);
    await d.insert(registrations).values({ eventId, identityHash: "h1", fields: { name: "王小明", email: "ming@example.com" }, source: "csv", participantId: pids[0] });
    await d.insert(roster).values({ eventId, identityHash: "h9", displayName: "名單上的人" });
    const [p] = await d.insert(polls).values({ eventId, title: "午餐", status: "closed" }).returning();
    const [o] = await d.insert(pollOptions).values({ pollId: p.id, label: "麵" }).returning();
    await d.insert(pollVotes).values(pids.map((participantId) => ({ pollId: p.id, participantId, optionIds: [o.id] })));
    const [prize] = await d.insert(prizes).values({ eventId, name: "頭獎", quantity: 1 }).returning();
    const [dr] = await d.insert(draws).values({ eventId, prizeId: prize.id, operatorName: "主持人大雄", poolSize: 2, poolHash: "x", winnerCount: 1 }).returning();
    await d.insert(drawResults).values({ drawId: dr.id, eventId, prizeId: prize.id, participantId: pids[1], status: "won", rank: 1, claimedAt: new Date(), claimedBy: "櫃台阿美" });
    await d.insert(auditLogs).values([
      { eventId, actorType: "participant", actorId: pids[0], actorName: "王小明", action: "participant.restore", detail: { participantId: pids[0] }, ip: "203.0.113.5" },
      { eventId, actorType: "admin", actorName: "管理者", action: "member.invite", detail: { email: "x@example.com", role: "staff" }, ip: "203.0.113.6" },
    ]);
  });

  it("清除個資、保留統計，且只會執行一次", async () => {
    const r = await anonymizeEvent(eventId, { type: "admin", name: "擁有者" }, { auto: false, ip: "203.0.113.7" });
    expect(r).toEqual({ participants: 2, registrations: 1, roster: 1 });
    const d = await getDb();

    const ps = await d.select().from(participants).where(eq(participants.eventId, eventId)).orderBy(participants.seq);
    expect(ps.map((p) => p.displayName)).toEqual(["來賓 #1", "來賓 #2"]);
    expect(ps.every((p) => Object.keys(p.fields).length === 0 && p.identityHash.startsWith("anon:") && p.tokenVersion === 2)).toBe(true);
    expect(ps.map((p) => p.verifiedBy)).toEqual([SELF_CHECKIN, STAFF_PLACEHOLDER]);

    expect(await d.select().from(registrations).where(eq(registrations.eventId, eventId))).toHaveLength(0);
    expect(await d.select().from(roster).where(eq(roster.eventId, eventId))).toHaveLength(0);
    expect(await d.select().from(pollVotes)).toHaveLength(2);
    const [win] = await d.select().from(drawResults).where(eq(drawResults.eventId, eventId));
    expect(win).toMatchObject({ status: "won", claimedBy: STAFF_PLACEHOLDER });
    const [dr] = await d.select().from(draws).where(eq(draws.eventId, eventId));
    expect(dr.operatorName).toBe(STAFF_PLACEHOLDER);

    const logs = await d.select().from(auditLogs).where(eq(auditLogs.eventId, eventId));
    const before = logs.filter((l) => l.action !== "event.anonymize");
    expect(before.every((l) => l.ip === null && !("email" in l.detail))).toBe(true);
    expect(before.find((l) => l.actorType === "participant")?.actorName).toBeNull();
    expect(before.find((l) => l.actorType === "admin")?.actorName).toBe("管理者");
    expect(logs.find((l) => l.action === "event.anonymize")).toMatchObject({ actorName: "擁有者", detail: { participants: 2, auto: false } });

    const ev = (await getEventById(eventId))!;
    expect(ev.anonymizedAt).toBeInstanceOf(Date);
    expect(ev.regToken).toBeNull();
    expect(await anonymizeEvent(eventId, { type: "system" }, { auto: true })).toBeNull();
  });

  it("清除後不再接受簽到與報名匯入", async () => {
    await expect(insertParticipant({ eventId, identityHash: "new", displayName: "新人", avatar: "🐼", fields: { name: "新人" } })).rejects.toMatchObject({ status: 409 });
    const ev = (await getEventById(eventId))!;
    await expect(upsertRegistrations(ev, [{ row: 2, values: { name: "新人" } }], "csv")).rejects.toMatchObject({ status: 409 });
  });
});

describe("每日排程", () => {
  it("只清除已到期且有結束時間的活動，並清理過期登入與舊紀錄的 IP", async () => {
    const d = await getDb();
    const now = new Date();
    const [due] = await d.insert(events).values({ code: "t-due", name: "到期", checkinFields: [], screenToken: "x", endsAt: new Date(now.getTime() - 31 * DAY), retentionDays: 30 }).returning();
    const [fresh] = await d.insert(events).values({ code: "t-fresh", name: "未到期", checkinFields: [], screenToken: "x", endsAt: new Date(now.getTime() - 10 * DAY) }).returning();
    const [noEnd] = await d.insert(events).values({ code: "t-noend", name: "沒結束時間", checkinFields: [], screenToken: "x" }).returning();
    const ids = (await dueEvents(now)).map((e) => e.id);
    expect(ids).toContain(due.id);
    expect(ids).not.toContain(fresh.id);
    expect(ids).not.toContain(noEnd.id);

    const [u] = await d.insert(adminUsers).values({ email: "ret@example.com", name: "R", passwordHash: "x" }).returning();
    await d.insert(adminSessions).values([
      { id: "expired", userId: u.id, expiresAt: new Date(now.getTime() - DAY) },
      { id: "valid", userId: u.id, expiresAt: new Date(now.getTime() + DAY) },
    ]);
    const [oldLog] = await d
      .insert(auditLogs)
      .values({ eventId: null, actorType: "system", action: "admin.login_failed", detail: { email: "who@example.com" }, ip: "198.51.100.1", createdAt: new Date(now.getTime() - 100 * DAY) })
      .returning();
    const [newLog] = await d
      .insert(auditLogs)
      .values({ eventId: null, actorType: "system", action: "admin.login_failed", detail: { email: "who@example.com" }, ip: "198.51.100.2" })
      .returning();

    const r = await runRetention(now);
    expect(r.anonymized.map((e) => e.id)).toContain(due.id);
    expect((await getEventById(fresh.id))!.anonymizedAt).toBeNull();
    expect((await d.select().from(adminSessions).where(eq(adminSessions.userId, u.id))).map((s) => s.id)).toEqual(["valid"]);
    const [o] = await d.select().from(auditLogs).where(eq(auditLogs.id, oldLog.id));
    expect(o).toMatchObject({ ip: null, detail: {} });
    const [n] = await d.select().from(auditLogs).where(eq(auditLogs.id, newLog.id));
    expect(n.ip).toBe("198.51.100.2");
  });
});
