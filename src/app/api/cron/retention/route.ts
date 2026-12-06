import { NextRequest } from "next/server";
import { requireCron } from "@/lib/cron-auth";
import { handle, ok } from "@/lib/http";
import { runRetention } from "@/server/retention";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** 排程（每天台灣時間 02:00，見 vercel.json）：清除超過保留期限的活動個資，並清理過期的登入與連結資料 */
export const GET = handle(async (req: NextRequest) => {
  requireCron(req);
  const r = await runRetention(new Date());
  console.log(`[cron] retention anonymized=${r.anonymized.length} sessions=${r.sessions} links=${r.links} systemLogs=${r.systemLogs}`);
  return ok({ anonymized: r.anonymized.map((e) => ({ id: e.id, ...e.result })), sessions: r.sessions, links: r.links, systemLogs: r.systemLogs });
});
