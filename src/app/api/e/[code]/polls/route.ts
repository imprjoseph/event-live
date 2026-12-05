import { NextRequest, NextResponse } from "next/server";
import { err, handle } from "@/lib/http";
import { getMe } from "@/lib/participant";
import { getEventByCode } from "@/server/events";
import { phonePolls } from "@/server/polls";

/** 手機：目前可投的投票與自己的票。GET /api/e/{code}/polls */
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/e/[code]/polls">) => {
  const { code } = await ctx.params;
  const event = await getEventByCode(code);
  if (!event) throw err.notFound("找不到這個活動");
  if (!event.modules.poll) throw err.bad("此活動未開放投票", "poll_disabled");
  const me = await getMe(event.id, req.headers.get("x-participant-token"));
  if (!me) throw err.auth("請先完成簽到");
  const data = await phonePolls(event, me.id);
  return NextResponse.json({ ok: true, data }, { headers: { "Cache-Control": "no-store" } });
});
