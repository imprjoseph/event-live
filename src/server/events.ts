import "server-only";
import { and, count, desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { eventState, events, participants, type Scene } from "@/db/schema";
import type { WallParticipant } from "@/lib/realtime-types";

export type EventRow = typeof events.$inferSelect;

/* 熱門路徑（每支手機每幾秒輪詢）用的小型記憶體快取，避免每次都查 events 表 */
type CacheEntry = { at: number; row: EventRow | null };
const g = globalThis as unknown as { __eventCache?: Map<string, CacheEntry> };
const cache = (g.__eventCache ??= new Map());
const TTL = 5_000;

export async function getEventByCode(code: string): Promise<EventRow | null> {
  const key = code.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.row;
  const db = await getDb();
  const rows = await db.select().from(events).where(eq(events.code, key)).limit(1);
  const row = rows[0] ?? null;
  cache.set(key, { at: Date.now(), row });
  return row;
}

export function invalidateEventCache(code?: string) {
  if (code) cache.delete(code.toLowerCase());
  else cache.clear();
}

export async function getEventById(id: string): Promise<EventRow | null> {
  const db = await getDb();
  const rows = await db.select().from(events).where(eq(events.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function getState(eventId: string): Promise<{ scene: Scene; version: number }> {
  const db = await getDb();
  const rows = await db
    .select({ scene: eventState.scene, version: eventState.version })
    .from(eventState)
    .where(eq(eventState.eventId, eventId))
    .limit(1);
  return rows[0] ?? { scene: { type: "idle" }, version: 0 };
}

export async function checkinCount(eventId: string): Promise<number> {
  const db = await getDb();
  const rows = await db.select({ n: count() }).from(participants).where(eq(participants.eventId, eventId));
  return rows[0]?.n ?? 0;
}

/** 最近 60 秒有活動的人數（即時在線） */
export async function onlineCount(eventId: string): Promise<number> {
  const db = await getDb();
  const rows = await db
    .select({ n: count() })
    .from(participants)
    .where(and(eq(participants.eventId, eventId), sql`${participants.lastSeenAt} > now() - interval '60 seconds'`));
  return rows[0]?.n ?? 0;
}

export async function recentCheckins(eventId: string, limit = 80): Promise<WallParticipant[]> {
  const db = await getDb();
  const rows = await db
    .select({
      id: participants.id,
      name: participants.displayName,
      avatar: participants.avatar,
      at: participants.checkedInAt,
    })
    .from(participants)
    .where(eq(participants.eventId, eventId))
    .orderBy(desc(participants.checkedInAt))
    .limit(limit);
  return rows.map((r) => ({ ...r, at: r.at.getTime() }));
}
