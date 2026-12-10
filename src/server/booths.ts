import "server-only";
import { and, asc, count, countDistinct, eq, ilike, inArray, lt, lte, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { booths, participants, stamps } from "@/db/schema";
import { hmac, safeEqual } from "@/lib/crypto";
import { parseSeqQuery } from "@/lib/seq";

export type BoothRow = typeof booths.$inferSelect;

/** 給手機與大螢幕看的公開欄位（不含驗證碼） */
export type PublicBooth = { id: string; name: string; emoji: string; description: string; verifyMode: BoothRow["verifyMode"] };

export function toPublicBooth(b: BoothRow): PublicBooth {
  return { id: b.id, name: b.name, emoji: b.emoji, description: b.description, verifyMode: b.verifyMode };
}

export async function listBooths(eventId: string): Promise<BoothRow[]> {
  const db = await getDb();
  return db.select().from(booths).where(eq(booths.eventId, eventId)).orderBy(asc(booths.sort), asc(booths.createdAt));
}

export async function getBoothByPublicCode(eventId: string, publicCode: string): Promise<BoothRow | null> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(booths)
    .where(and(eq(booths.eventId, eventId), eq(booths.publicCode, publicCode.toLowerCase())))
    .limit(1);
  return rows[0] ?? null;
}

export async function myStampBoothIds(participantId: string): Promise<Set<string>> {
  const db = await getDb();
  const rows = await db.select({ boothId: stamps.boothId }).from(stamps).where(eq(stamps.participantId, participantId));
  return new Set(rows.map((r) => r.boothId));
}

export type BoothStat = { id: string; name: string; emoji: string; visits: number };
export type BoothSummary = {
  booths: BoothStat[];
  /** 總集章數 */
  totalStamps: number;
  /** 至少集到 1 章的人數 */
  visitors: number;
  /** 集滿目標章數的人數 */
  completed: number;
  checkins: number;
  goal: number;
};

/** 各攤參觀數（= 在該攤集章的不重複人數）與整體統計 */
export async function boothSummary(eventId: string, goal: number): Promise<BoothSummary> {
  const db = await getDb();
  const [perBooth, perPerson, checkins] = await Promise.all([
    db
      .select({ id: booths.id, name: booths.name, emoji: booths.emoji, sort: booths.sort, visits: count(stamps.id) })
      .from(booths)
      .leftJoin(stamps, eq(stamps.boothId, booths.id))
      .where(eq(booths.eventId, eventId))
      .groupBy(booths.id),
    db
      .select({
        visitors: countDistinct(stamps.participantId),
        total: count(stamps.id),
        completed: sql<number>`(
          select count(*)::int from (
            select participant_id from ${stamps} where ${stamps.eventId} = ${eventId}
            group by participant_id having count(*) >= ${goal}
          ) t
        )`,
      })
      .from(stamps)
      .where(eq(stamps.eventId, eventId)),
    db.select({ n: count() }).from(participants).where(eq(participants.eventId, eventId)),
  ]);
  const list = perBooth
    .map((b) => ({ id: b.id, name: b.name, emoji: b.emoji, visits: Number(b.visits) }))
    .sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name, "zh-Hant"));
  return {
    booths: list,
    totalStamps: Number(perPerson[0]?.total ?? 0),
    visitors: Number(perPerson[0]?.visitors ?? 0),
    completed: Number(perPerson[0]?.completed ?? 0),
    checkins: checkins[0]?.n ?? 0,
    goal,
  };
}

/** 攤位數少於設定章數時，以攤位數為完成門檻 */
export function effectiveGoal(stampGoal: number, boothCount: number): number {
  return boothCount > 0 ? Math.min(stampGoal, boothCount) : stampGoal;
}

/* ------------------------------------------------------------------ */
/* 集章（來賓自己掃攤位 QR、或攤位工作人員代為集章共用）                  */
/* ------------------------------------------------------------------ */

export type StampOutcome = { stamped: boolean; already: boolean; count: number; goal: number; boothCount: number; completedNow: boolean };

/**
 * 發一枚章。同一攤只能集一次（資料庫唯一約束），重複時 stamped=false。
 * 「剛好集滿」以這枚章的先後順序判斷：同一人同時在多攤集章時，也只有第 goal 枚會觸發。
 */
export async function awardStamp(
  event: { id: string; stampGoal: number },
  boothId: string,
  participantId: string,
  method: "self" | "code" | "staff",
): Promise<StampOutcome> {
  const db = await getDb();
  const inserted = await db
    .insert(stamps)
    .values({ eventId: event.id, boothId, participantId, method })
    .onConflictDoNothing()
    .returning({ id: stamps.id, createdAt: stamps.createdAt });
  const isNew = inserted.length > 0;
  const [mine, boothCount] = await Promise.all([
    db.select({ n: count() }).from(stamps).where(eq(stamps.participantId, participantId)).then((r) => r[0]?.n ?? 0),
    db.select({ n: count() }).from(booths).where(eq(booths.eventId, event.id)).then((r) => r[0]?.n ?? 0),
  ]);
  const goal = effectiveGoal(event.stampGoal, boothCount);
  let completedNow = false;
  if (isNew && mine >= goal) {
    const s = inserted[0];
    const order = await db
      .select({ n: count() })
      .from(stamps)
      .where(
        and(
          eq(stamps.participantId, participantId),
          or(lt(stamps.createdAt, s.createdAt), and(eq(stamps.createdAt, s.createdAt), lte(stamps.id, s.id))),
        ),
      )
      .then((r) => r[0]?.n ?? 0);
    completedNow = order === goal;
  }
  return { stamped: isNew, already: !isNew, count: mine, goal, boothCount, completedNow };
}

/* ------------------------------------------------------------------ */
/* 攤位工作人員連結：/stamp/{boothId}.{簽章}，不需登入、只能幫這一攤集章    */
/* staffKeyVersion +1 即可讓舊連結全部失效                               */
/* ------------------------------------------------------------------ */

const staffSig = (b: Pick<BoothRow, "id" | "staffKeyVersion">) => hmac(`booth-staff:${b.id}:${b.staffKeyVersion}`).slice(0, 24);

export function boothStaffKey(b: Pick<BoothRow, "id" | "staffKeyVersion">): string {
  return `${b.id}.${staffSig(b)}`;
}

export async function getBoothByStaffKey(key: string): Promise<BoothRow | null> {
  const m = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{24})$/.exec(key);
  if (!m) return null;
  const db = await getDb();
  const [b] = await db.select().from(booths).where(eq(booths.id, m[1])).limit(1);
  return b && safeEqual(m[2], staffSig(b)) ? b : null;
}

/** 工作人員畫面看到的來賓：只有暱稱、頭像、報到序號與集章進度（連結可能外流，不顯示任何個資） */
export type StaffGuest = { id: string; displayName: string; avatar: string; seq: number | null; stamped: boolean; count: number };

async function toStaffGuests(boothId: string, rows: { id: string; displayName: string; avatar: string; seq: number | null }[]): Promise<StaffGuest[]> {
  if (rows.length === 0) return [];
  const db = await getDb();
  const ids = rows.map((r) => r.id);
  const counts = await db
    .select({ pid: stamps.participantId, n: count(), here: sql<number>`count(*) filter (where ${stamps.boothId} = ${boothId})::int` })
    .from(stamps)
    .where(inArray(stamps.participantId, ids))
    .groupBy(stamps.participantId);
  const by = new Map(counts.map((c) => [c.pid, c]));
  return rows.map((r) => ({ ...r, stamped: (by.get(r.id)?.here ?? 0) > 0, count: Number(by.get(r.id)?.n ?? 0) }));
}

export async function staffGuest(eventId: string, boothId: string, participantId: string): Promise<StaffGuest | null> {
  const db = await getDb();
  const rows = await db
    .select({ id: participants.id, displayName: participants.displayName, avatar: participants.avatar, seq: participants.seq })
    .from(participants)
    .where(and(eq(participants.id, participantId), eq(participants.eventId, eventId)))
    .limit(1);
  return (await toStaffGuests(boothId, rows))[0] ?? null;
}

/** 以報到序號或暱稱搜尋（不查姓名、手機、Email 等簽到欄位） */
export async function staffSearch(eventId: string, boothId: string, q: string): Promise<StaffGuest[]> {
  const term = q.trim().slice(0, 30);
  if (!term) return [];
  const seqQ = parseSeqQuery(term);
  const like = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const db = await getDb();
  const rows = await db
    .select({ id: participants.id, displayName: participants.displayName, avatar: participants.avatar, seq: participants.seq })
    .from(participants)
    .where(and(eq(participants.eventId, eventId), or(seqQ !== null ? eq(participants.seq, seqQ) : sql`false`, ilike(participants.displayName, like))))
    .orderBy(asc(participants.seq))
    .limit(8);
  return toStaffGuests(boothId, rows);
}
