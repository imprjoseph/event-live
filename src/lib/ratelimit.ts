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

/**
 * 只檢查、不計數：已達上限就丟出 429。
 * 用於「猜錯才計數」的情境（報到碼、驗證碼）：先檢查再比對，
 * 否則達上限後猜對的那一次仍會通過，限流就失去防暴力猜測的作用。
 */
export async function assertUnderLimit(key: string, limit: number, windowSec: number): Promise<void> {
  const db = await getDb();
  const rows = await db
    .select({ count: rateLimits.count })
    .from(rateLimits)
    .where(sql`${rateLimits.key} = ${key} and ${rateLimits.windowStart} >= now() - make_interval(secs => ${windowSec})`)
    .limit(1);
  if ((rows[0]?.count ?? 0) >= limit) throw err.tooMany();
}
