import "server-only";
import { safeEqual } from "./crypto";
import { err } from "./http";

/** Vercel Cron 會帶 Authorization: Bearer ${CRON_SECRET}；未設定 CRON_SECRET 時一律拒絕 */
export function requireCron(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) throw err.auth("unauthorized");
}
