import "server-only";
import { and, asc, count, countDistinct, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { booths, participants, stamps } from "@/db/schema";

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
