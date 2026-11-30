import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { rateLimits } from "@/db/schema";
import { err } from "./http";

/**
 * 固定視窗限流，計數存在資料庫，因此在多個 serverless instance 之間也一致。
 * 超過上限時丟出 429。
 */
export async function rateLimit(key: string, limit: number, windowSec: number): Promise<void> {
  const db = await getDb();
  const now = new Date();
  const rows = await db
    .insert(rateLimits)
    .values({ key, count: 1, windowStart: now })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${rateLimits.windowStart} < now() - make_interval(secs => ${windowSec}) then 1 else ${rateLimits.count} + 1 end`,
        windowStart: sql`case when ${rateLimits.windowStart} < now() - make_interval(secs => ${windowSec}) then now() else ${rateLimits.windowStart} end`,
      },
    })
    .returning({ count: rateLimits.count });
  if ((rows[0]?.count ?? 0) > limit) throw err.tooMany();
}
