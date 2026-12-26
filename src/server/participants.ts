import "server-only";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { events, participants, type CheckinField } from "@/db/schema";
import { err } from "@/lib/http";
import { assertFieldsCurrent, lockEvent } from "./checkin-fields";

type NewParticipant = Omit<typeof participants.$inferInsert, "seq">;

/**
 * 建立參與者並配發報到序號（同一活動連號、不跳號）。
 * 以活動為單位的 advisory lock 串行化，同時湧入大量簽到也不會重號；
 * 已簽到過（identity 重複）時回傳 null，不消耗序號。
 * usedFields：計算 identityHash 時所用的簽到欄位；若主辦人剛改過欄位則拒絕寫入。
 */
export async function insertParticipant(values: NewParticipant, usedFields?: CheckinField[]) {
  const db = await getDb();
  return db.transaction(async (tx) => {
    await lockEvent(tx, values.eventId);
    // 個資已清除的活動不再收集新資料（與清除共用同一個 lock）
    const [ev] = await tx.select({ anonymizedAt: events.anonymizedAt, fields: events.checkinFields }).from(events).where(eq(events.id, values.eventId)).limit(1);
    if (ev?.anonymizedAt) throw err.conflict("這場活動已結束且資料已清除，無法再簽到", "event_anonymized");
    if (usedFields) assertFieldsCurrent(ev?.fields, usedFields);
    const rows = await tx
      .insert(participants)
      .values({
        ...values,
        seq: sql`(select coalesce(max(${participants.seq}), 0) + 1 from ${participants} where ${participants.eventId} = ${values.eventId})`,
      })
      .onConflictDoNothing({ target: [participants.eventId, participants.identityHash] })
      .returning();
    return rows[0] ?? null;
  });
}
