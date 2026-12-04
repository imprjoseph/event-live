import "server-only";
import { and, asc, desc, eq, gt, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { eventState, realtimeOutbox } from "@/db/schema";
import type { RealtimeMessage } from "./realtime-types";
import { invalidateStateCache } from "@/server/events";

/**
 * 多台伺服器模式（Vercel 等 serverless）：publish 寫入資料庫外送匣，SSE 由資料庫讀取。
 * 單機（next start / next dev）只用記憶體事件匯流排，最即時也不佔資料庫。
 */
export const outboxEnabled = () => !!process.env.VERCEL || process.env.REALTIME_OUTBOX === "1";

type Listener = (msg: RealtimeMessage) => void;
type Bus = Map<string, Set<Listener>>;

const g = globalThis as unknown as { __eventLiveBus?: Bus };
const bus: Bus = (g.__eventLiveBus ??= new Map());

export function subscribe(eventId: string, fn: Listener): () => void {
  let set = bus.get(eventId);
  if (!set) bus.set(eventId, (set = new Set()));
  set.add(fn);
  return () => {
    set!.delete(fn);
    if (set!.size === 0) bus.delete(eventId);
  };
}

/**
 * 發送即時事件。
 * - bumpVersion=true 時同時遞增 event_state.version，讓輪詢中的手機知道要重抓狀態
 * - 單機（next start / next dev）透過記憶體事件匯流排送到 SSE 連線
 * - 設定 SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY 時，另外透過 Supabase Realtime Broadcast 送出（多機部署用）
 */
export async function publish(
  eventId: string,
  type: RealtimeMessage["type"],
  payload: Record<string, unknown> = {},
  opts: { bumpVersion?: boolean } = {},
): Promise<RealtimeMessage> {
  let v = 0;
  if (opts.bumpVersion) {
    const db = await getDb();
    const rows = await db
      .update(eventState)
      .set({ version: sql`${eventState.version} + 1`, updatedAt: new Date() })
      .where(eq(eventState.eventId, eventId))
      .returning({ version: eventState.version });
    v = rows[0]?.version ?? 0;
    invalidateStateCache(eventId);
  }
  const msg = { type, v, ts: Date.now(), payload } as RealtimeMessage;
  if (outboxEnabled()) {
    try {
      const db = await getDb();
      await db.insert(realtimeOutbox).values({ eventId, msg });
    } catch (e) {
      // 寫入失敗不影響主要操作；大螢幕重連時會重抓完整快照
      console.error("[realtime] outbox insert failed", e);
    }
  }
  bus.get(eventId)?.forEach((fn) => {
    try {
      fn(msg);
    } catch (e) {
      console.error("[realtime] listener error", e);
    }
  });
  void broadcastSupabase(eventId, msg);
  return msg;
}

async function broadcastSupabase(eventId: string, msg: RealtimeMessage) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return;
  try {
    await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: "POST",
      // 新版 secret key（sb_secret_…）只能放在 apikey；舊版 service_role JWT 另需 Authorization
      headers: {
        apikey: key,
        ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ messages: [{ topic: `event:${eventId}`, event: "msg", payload: msg }] }),
    });
  } catch (e) {
    console.error("[realtime] supabase broadcast failed", e);
  }
}

/** 外送匣：讀取某活動在 afterId 之後的事件（依 id 遞增） */
export async function readOutbox(eventId: string, afterId: number, limit = 100) {
  const db = await getDb();
  return db
    .select({ id: realtimeOutbox.id, msg: realtimeOutbox.msg })
    .from(realtimeOutbox)
    .where(and(eq(realtimeOutbox.eventId, eventId), gt(realtimeOutbox.id, afterId)))
    .orderBy(asc(realtimeOutbox.id))
    .limit(limit) as Promise<{ id: number; msg: RealtimeMessage }[]>;
}

export async function latestOutboxId(eventId: string): Promise<number> {
  const db = await getDb();
  const [r] = await db
    .select({ id: realtimeOutbox.id })
    .from(realtimeOutbox)
    .where(eq(realtimeOutbox.eventId, eventId))
    .orderBy(desc(realtimeOutbox.id))
    .limit(1);
  return r?.id ?? 0;
}
