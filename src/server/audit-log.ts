import "server-only";
import { and, desc, eq, inArray, isNull, like, or, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { auditLogs, booths, participants, polls, prizes, quizQuestions } from "@/db/schema";
import { AUDIT_CATEGORIES, auditIds, type AuditCategory, type AuditNames } from "@/lib/audit-format";

export type AuditRow = typeof auditLogs.$inferSelect;
export type ActorType = AuditRow["actorType"];

export type AuditQuery = {
  category?: AuditCategory;
  actor?: ActorType | null;
  cursor?: { at: Date; id: string } | null;
  limit?: number;
};

function filters(eventId: string | null, q: AuditQuery): SQL[] {
  const w: SQL[] = [eventId ? eq(auditLogs.eventId, eventId) : isNull(auditLogs.eventId)];
  if (q.category === "export") w.push(like(auditLogs.action, "%.export_csv"));
  else if (q.category && q.category !== "all") {
    const ors = AUDIT_CATEGORIES[q.category].prefixes.map((p) => like(auditLogs.action, `${p}%`));
    if (ors.length) w.push(or(...ors)!);
  }
  if (q.actor) w.push(eq(auditLogs.actorType, q.actor));
  if (q.cursor) w.push(sql`(${auditLogs.createdAt}, ${auditLogs.id}) < (${q.cursor.at.toISOString()}::timestamptz, ${q.cursor.id}::uuid)`);
  return w;
}

/** 由新到舊分頁讀取；多讀一筆判斷是否還有下一頁。eventId = null 讀系統層級紀錄（登入） */
export async function listAudit(eventId: string | null, q: AuditQuery = {}) {
  const limit = Math.min(Math.max(q.limit ?? 50, 1), 5000);
  const db = await getDb();
  const rows = await db
    .select()
    .from(auditLogs)
    .where(and(...filters(eventId, q)))
    .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
    .limit(limit + 1);
  return { rows: rows.slice(0, limit), hasMore: rows.length > limit };
}

/** 查出紀錄中提到的參加者、題目、投票、獎項、攤位名稱（已刪除者查不到則不顯示） */
export async function auditNames(eventId: string, rows: Pick<AuditRow, "detail">[]): Promise<AuditNames> {
  const ids = [...new Set(rows.flatMap((r) => auditIds(r.detail)))];
  const names: AuditNames = new Map();
  if (!ids.length) return names;
  const db = await getDb();
  const [p, pl, qz, pr, bo] = await Promise.all([
    db
      .select({ id: participants.id, name: participants.displayName, seq: participants.seq })
      .from(participants)
      .where(and(eq(participants.eventId, eventId), inArray(participants.id, ids))),
    db.select({ id: polls.id, name: polls.title }).from(polls).where(and(eq(polls.eventId, eventId), inArray(polls.id, ids))),
    db.select({ id: quizQuestions.id, name: quizQuestions.prompt }).from(quizQuestions).where(and(eq(quizQuestions.eventId, eventId), inArray(quizQuestions.id, ids))),
    db.select({ id: prizes.id, name: prizes.name }).from(prizes).where(and(eq(prizes.eventId, eventId), inArray(prizes.id, ids))),
    db.select({ id: booths.id, name: booths.name }).from(booths).where(and(eq(booths.eventId, eventId), inArray(booths.id, ids))),
  ]);
  for (const r of p) names.set(r.id, r.seq ? `${r.name} #${r.seq}` : r.name);
  for (const r of [...pl, ...qz, ...pr, ...bo]) names.set(r.id, r.name);
  return names;
}
