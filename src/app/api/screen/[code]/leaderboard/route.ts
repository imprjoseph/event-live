import { NextRequest } from "next/server";
import { err, handle, ok } from "@/lib/http";
import { leaderboardScreenData } from "@/server/quiz";
import { requireScreen } from "@/server/screen";

/** 大螢幕：問答排行榜前 10 名，GET /api/screen/{code}/leaderboard?t={token} */
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/screen/[code]/leaderboard">) => {
  const { code } = await ctx.params;
  const event = await requireScreen(code, req.nextUrl.searchParams.get("t"));
  if (!event.modules.quiz) throw err.bad("此活動未開放問答", "quiz_disabled");
  return ok(await leaderboardScreenData(event), { headers: { "Cache-Control": "no-store" } });
});
