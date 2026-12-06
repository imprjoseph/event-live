import "server-only";
import { and, eq, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { adminInvites, adminSessions, auditLogs, draws, drawResults, events, participants, realtimeOutbox, registrations, roster } from "@/db/schema";
import { audit } from "@/lib/audit";
import { SYSTEM_LOG_DAYS } from "@/lib/retention";
import { invalidateEventCache } from "./events";
import { SELF_CHECKIN } from "./onsite";

/** 清除後取代工作人員姓名的文字 */
export const STAFF_PLACEHOLDER = "工作人員";

type Actor = { type: "admin" | "system"; id?: string; name?: string };

export type AnonymizeResult = { participants: number; registrations: number; roster: number };

/**
 * 清除單一活動的個資，只保留統計：
 * - 刪除報名名單、舊版名單、待接受的成員邀請、即時事件外送匣
 * - 參與者：清空簽到欄位、暱稱改為「來賓 #序號」、身分雜湊改為隨機值、所有裝置登出
 * - 抽獎與報到：工作人員姓名改為「工作人員」、取消原因清除
 * - 操作紀錄：清除來源 IP、參加者與工作人員名稱、detail 中的 Email 與原因
 * 投票、問答、集章、抽獎結果仍連到（已匿名的）參與者，所以報表數字不變。
 * 與簽到共用同一個 advisory lock，清除期間不會有新簽到寫入。
 */
export async function anonymizeEvent(eventId: string, actor: Actor, opts: { auto: boolean; ip?: string }): Promise<AnonymizeResult | null> {
  const db = await getDb();
  const res = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`seq:${eventId}`}))`);
    const [ev] = await tx
      .update(events)
      .set({ anonymizedAt: new Date(), regToken: null, reminderSchedule: "off", reminderNote: "", updatedAt: new Date() })
      .where(and(eq(events.id, eventId), isNull(events.anonymizedAt)))
      .returning({ code: events.code });
    if (!ev) return null; // 已清除過（或活動不存在）

    const regs = await tx.delete(registrations).where(eq(registrations.eventId, eventId)).returning({ id: registrations.id });
    const ros = await tx.delete(roster).where(eq(roster.eventId, eventId)).returning({ id: roster.id });
    await tx.delete(adminInvites).where(eq(adminInvites.eventId, eventId));
    await tx.delete(realtimeOutbox).where(eq(realtimeOutbox.eventId, eventId));

    const ps = await tx
      .update(participants)
      .set({
        fields: {},
        displayName: sql`case when ${participants.seq} is null then '來賓' else '來賓 #' || ${participants.seq} end`,
        identityHash: sql`'anon:' || ${participants.id}::text`,
        verifiedBy: sql`case when ${participants.verifiedBy} is null or ${participants.verifiedBy} = ${SELF_CHECKIN} then ${participants.verifiedBy} else ${STAFF_PLACEHOLDER} end`,
        tokenVersion: sql`${participants.tokenVersion} + 1`,
      })
      .where(eq(participants.eventId, eventId))
      .returning({ id: participants.id });

    await tx
      .update(drawResults)
      .set({
        claimedBy: sql`case when ${drawResults.claimedBy} is null then null else ${STAFF_PLACEHOLDER} end`,
        revokedBy: sql`case when ${drawResults.revokedBy} is null then null else ${STAFF_PLACEHOLDER} end`,
        revokeReason: sql`case when ${drawResults.revokeReason} is null then null else '（已清除）' end`,
      })
      .where(eq(drawResults.eventId, eventId));
    await tx.update(draws).set({ operatorName: STAFF_PLACEHOLDER }).where(eq(draws.eventId, eventId));

    await tx
      .update(auditLogs)
      .set({
        ip: null,
        actorName: sql`case when ${auditLogs.actorType} in ('participant', 'staff') then null else ${auditLogs.actorName} end`,
        detail: sql`${auditLogs.detail} - 'email' - 'reason' - 'displayName'`,
      })
      .where(eq(auditLogs.eventId, eventId));

    return { code: ev.code, result: { participants: ps.length, registrations: regs.length, roster: ros.length } };
  });
  if (!res) return null;
  invalidateEventCache(res.code);
  // 紀錄寫在清除之後，保留「誰在何時清除」（自動清除不記 IP）
  await audit(eventId, actor, "event.anonymize", { ...res.result, auto: opts.auto }, opts.auto ? undefined : opts.ip);
  return res.result;
}

/** 已超過保留期限、尚未清除的活動（沒有結束時間的不算） */
export async function dueEvents(now: Date) {
  const db = await getDb();
  return db
    .select({ id: events.id, name: events.name })
    .from(events)
    .where(
      and(
        isNull(events.anonymizedAt),
        isNotNull(events.endsAt),
        sql`${events.endsAt} + make_interval(days => ${events.retentionDays}) <= ${now.toISOString()}::timestamptz`,
      ),
    );
}

/**
 * 每日排程：清除到期活動的個資，並清理系統層級資料：
 * 過期的後台 session、已使用或過期 30 天以上的邀請／重設連結、
 * 90 天前登入紀錄的 IP 與失敗登入的 Email。
 */
export async function runRetention(now = new Date()) {
  const db = await getDb();
  const anonymized: { id: string; name: string; result: AnonymizeResult }[] = [];
  for (const e of await dueEvents(now)) {
    const result = await anonymizeEvent(e.id, { type: "system" }, { auto: true });
    if (result) anonymized.push({ ...e, result });
  }
  const monthAgo = new Date(now.getTime() - 30 * 86400_000);
  const logCutoff = new Date(now.getTime() - SYSTEM_LOG_DAYS * 86400_000);
  const sessions = await db.delete(adminSessions).where(lt(adminSessions.expiresAt, now)).returning({ id: adminSessions.id });
  const links = await db
    .delete(adminInvites)
    .where(and(lt(adminInvites.createdAt, monthAgo), or(isNotNull(adminInvites.usedAt), lt(adminInvites.expiresAt, now))))
    .returning({ id: adminInvites.id });
  const logs = await db
    .update(auditLogs)
    .set({ ip: null, detail: sql`${auditLogs.detail} - 'email'` })
    .where(and(isNull(auditLogs.eventId), lt(auditLogs.createdAt, logCutoff), or(isNotNull(auditLogs.ip), sql`${auditLogs.detail} ? 'email'`)))
    .returning({ id: auditLogs.id });
  return { anonymized, sessions: sessions.length, links: links.length, systemLogs: logs.length };
}
