import "server-only";
import { count, eq, sql } from "drizzle-orm";
import { getDb, type DB } from "@/db";
import { events, participants, registrations, roster, type CheckinField } from "@/db/schema";
import { sameCheckinFields } from "@/lib/checkin-fields";
import { err } from "@/lib/http";
import { sameIdentity } from "@/lib/identity";

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

/** 以活動為單位的 lock：簽到、匯入名單、清除個資與修改簽到欄位互斥，交易結束自動釋放 */
export async function lockEvent(tx: Tx, eventId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`seq:${eventId}`}))`);
}

/**
 * 寫入身分雜湊前（已取得 lock）確認雜湊所用的欄位仍是目前設定。
 * 其他機器的活動快取最多晚幾秒，沒有這道檢查會以舊欄位存入，之後就無法防重複。
 */
export function assertFieldsCurrent(current: CheckinField[] | undefined, used: CheckinField[]) {
  if (current && !sameIdentity(current, used)) throw err.conflict("簽到資料欄位剛剛更新，請確認後再送出一次", "checkin_fields_changed");
}

type Reader = Pick<DB, "select">;

/** 已有簽到或報名資料時，欄位不能再改：既有資料的身分雜湊是用舊欄位算的 */
export async function checkinFieldsUsage(eventId: string, db?: Reader) {
  const d = db ?? (await getDb());
  const [p] = await d.select({ n: count() }).from(participants).where(eq(participants.eventId, eventId));
  const [r] = await d.select({ n: count() }).from(registrations).where(eq(registrations.eventId, eventId));
  const [o] = await d.select({ n: count() }).from(roster).where(eq(roster.eventId, eventId));
  return { participants: p.n, registrations: r.n + o.n };
}

/** 給後台顯示的說明；null 表示可以修改 */
export function fieldsLockedReason(u: { participants: number; registrations: number }): string | null {
  const why = [u.participants && `${u.participants} 人簽到`, u.registrations && `${u.registrations} 筆報名資料`].filter(Boolean);
  return why.length ? `已有 ${why.join("、")}` : null;
}

/**
 * 更新活動設定。checkinFields 有給且與目前不同時，只有在沒有任何簽到與報名資料時才允許；
 * 不允許時整筆不寫入。
 */
export async function updateEventSettings(
  eventId: string,
  patch: Partial<typeof events.$inferInsert>,
  checkinFields?: CheckinField[],
) {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const set = { ...patch };
    if (checkinFields) {
      await lockEvent(tx, eventId);
      const [ev] = await tx.select({ fields: events.checkinFields }).from(events).where(eq(events.id, eventId)).limit(1);
      if (!ev) throw err.notFound("找不到活動");
      if (!sameCheckinFields(ev.fields, checkinFields)) {
        const reason = fieldsLockedReason(await checkinFieldsUsage(eventId, tx));
        if (reason) throw err.conflict(`${reason}，簽到資料欄位不能再改。這次的設定都沒有儲存，請重新整理頁面後再修改其他設定`, "checkin_fields_locked");
        set.checkinFields = checkinFields;
      }
    }
    const [row] = await tx.update(events).set(set).where(eq(events.id, eventId)).returning({ code: events.code });
    return { code: row?.code, changed: Object.keys(set) };
  });
}
