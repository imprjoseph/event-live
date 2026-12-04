import { NextRequest } from "next/server";
import { lt, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { rateLimits, realtimeOutbox } from "@/db/schema";
import { safeEqual } from "@/lib/crypto";
import { err, handle, ok } from "@/lib/http";

export const dynamic = "force-dynamic";

/**
 * 排程（Vercel Cron，見 vercel.json）：
 * 1) 定期查詢資料庫，避免 Supabase 免費方案閒置 7 天後自動暫停
 * 2) 清除過期的即時事件與限流紀錄
 * Vercel 會帶 Authorization: Bearer ${CRON_SECRET}；未設定 CRON_SECRET 時一律拒絕。
 */
export const GET = handle(async (req: NextRequest) => {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) throw err.auth("unauthorized");

  const db = await getDb();
  const dayAgo = new Date(Date.now() - 24 * 3600_000);
  await db.execute(sql`select 1`);
  const outbox = await db.delete(realtimeOutbox).where(lt(realtimeOutbox.createdAt, dayAgo)).returning({ id: realtimeOutbox.id });
  const limits = await db.delete(rateLimits).where(lt(rateLimits.windowStart, dayAgo)).returning({ key: rateLimits.key });
  console.log(`[cron] keepalive ok, cleaned outbox=${outbox.length} rate_limits=${limits.length}`);
  return ok({ at: new Date().toISOString(), cleaned: { outbox: outbox.length, rateLimits: limits.length } });
});
