import "server-only";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { eventState } from "@/db/schema";
import type { RealtimeMessage } from "./realtime-types";
import { invalidateStateCache } from "@/server/events";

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
