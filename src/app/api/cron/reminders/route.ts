import { NextRequest } from "next/server";
import { requireCron } from "@/lib/cron-auth";
import { handle, ok } from "@/lib/http";
import { getEventById } from "@/server/events";
import { runScheduledReminders } from "@/server/reminders";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** 排程（每天台灣時間 09:00，見 vercel.json）：寄出設定為「前一天／前兩天」的會前提醒 */
export const GET = handle(async (req: NextRequest) => {
  requireCron(req);
  const results = await runScheduledReminders(new Date(), getEventById);
  console.log(`[cron] reminders`, JSON.stringify(results));
  return ok({ results });
});
