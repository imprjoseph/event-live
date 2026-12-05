import { NextRequest } from "next/server";
import { err, handle, ok } from "@/lib/http";
import { pollScreenData } from "@/server/polls";
import { requireScreen } from "@/server/screen";

/** 大螢幕：只抓投票計票（比整份快照輕），GET /api/screen/{code}/poll?t={token}&id={pollId} */
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/screen/[code]/poll">) => {
  const { code } = await ctx.params;
  const event = await requireScreen(code, req.nextUrl.searchParams.get("t"));
  if (!event.modules.poll) throw err.bad("此活動未開放投票", "poll_disabled");
  const data = await pollScreenData(event, req.nextUrl.searchParams.get("id") ?? "");
  if (!data) throw err.notFound("找不到這個投票");
  return ok(data, { headers: { "Cache-Control": "no-store" } });
});
