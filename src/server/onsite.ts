import "server-only";
import { and, count, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { participants } from "@/db/schema";

/** 自助報到者的 verified_by 標記（工作人員報到則記錄工作人員姓名） */
export const SELF_CHECKIN = "自助報到";

/** 自助報到：只在尚未報到時寫入，重複送出不會覆蓋第一次的時間 */
export async function selfVerify(eventId: string, participantId: string): Promise<{ verifiedAt: Date; isNew: boolean } | null> {
  const db = await getDb();
  const updated = await db
    .update(participants)
    .set({ verifiedAt: new Date(), verifiedBy: SELF_CHECKIN })
    .where(and(eq(participants.id, participantId), eq(participants.eventId, eventId), isNull(participants.verifiedAt)))
    .returning({ verifiedAt: participants.verifiedAt });
  if (updated[0]?.verifiedAt) return { verifiedAt: updated[0].verifiedAt, isNew: true };
  const [row] = await db
    .select({ verifiedAt: participants.verifiedAt })
    .from(participants)
    .where(and(eq(participants.id, participantId), eq(participants.eventId, eventId)))
    .limit(1);
  return row?.verifiedAt ? { verifiedAt: row.verifiedAt, isNew: false } : null;
}

export async function onsiteCount(eventId: string): Promise<number> {
  const db = await getDb();
  const [r] = await db
    .select({ n: count() })
    .from(participants)
    .where(and(eq(participants.eventId, eventId), isNotNull(participants.verifiedAt)));
  return r?.n ?? 0;
}

export async function onsiteStats(eventId: string) {
  const db = await getDb();
  const [r] = await db
    .select({
      registered: count(),
      verified: sql<number>`count(${participants.verifiedAt})::int`,
      self: sql<number>`count(*) filter (where ${participants.verifiedBy} = ${SELF_CHECKIN})::int`,
    })
    .from(participants)
    .where(eq(participants.eventId, eventId));
  const registered = r?.registered ?? 0;
  const verified = r?.verified ?? 0;
  const self = r?.self ?? 0;
  return { registered, verified, self, staff: verified - self, absent: registered - verified };
}

export async function recentOnsite(eventId: string, limit = 12) {
  const db = await getDb();
  return db
    .select({
      id: participants.id,
      displayName: participants.displayName,
      avatar: participants.avatar,
      seq: participants.seq,
      fields: participants.fields,
      verifiedAt: participants.verifiedAt,
      verifiedBy: participants.verifiedBy,
    })
    .from(participants)
    .where(and(eq(participants.eventId, eventId), isNotNull(participants.verifiedAt)))
    .orderBy(desc(participants.verifiedAt))
    .limit(limit);
}

/** 出席名單（含個資，僅供 admin 匯出） */
export async function attendanceRows(eventId: string) {
  const db = await getDb();
  return db
    .select({
      seq: participants.seq,
      displayName: participants.displayName,
      fields: participants.fields,
      checkedInAt: participants.checkedInAt,
      verifiedAt: participants.verifiedAt,
      verifiedBy: participants.verifiedBy,
    })
    .from(participants)
    .where(eq(participants.eventId, eventId))
    .orderBy(sql`${participants.seq} asc nulls last`, participants.checkedInAt);
}

/** 報到成功後：更新參與者快取並通知大螢幕／後台人數 */
export async function announceOnsite(eventId: string, participantId: string, verifiedAt: Date) {
  const { patchParticipantCache } = await import("@/lib/participant");
  const { publish } = await import("@/lib/realtime");
  patchParticipantCache(participantId, { verifiedAt, verifiedBy: SELF_CHECKIN });
  await publish(eventId, "onsite.verified", { count: await onsiteCount(eventId) });
}

/**
 * 報到碼猜錯限制：同一人（或同一身分）10 分鐘 6 次、同一 IP 10 分鐘 60 次（會場 Wi-Fi 共用 IP）。
 * 先 guard 再比對，猜錯才 fail 計數。
 */
export const ONSITE_GUESS = { perKey: 6, perIp: 60, windowSec: 600 } as const;
