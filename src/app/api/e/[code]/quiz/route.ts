import { NextRequest, NextResponse } from "next/server";
import { err, handle } from "@/lib/http";
import { getMe } from "@/lib/participant";
import { getEventByCode } from "@/server/events";
import { phoneQuiz } from "@/server/quiz";

/** 手機：目前題目、自己的答案與排名。GET /api/e/{code}/quiz */
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/e/[code]/quiz">) => {
  const { code } = await ctx.params;
  const event = await getEventByCode(code);
  if (!event) throw err.notFound("找不到這個活動");
  if (!event.modules.quiz) throw err.bad("此活動未開放問答", "quiz_disabled");
  const me = await getMe(event.id, req.headers.get("x-participant-token"));
  if (!me) throw err.auth("請先完成簽到");
  const data = await phoneQuiz(event, me.id);
  return NextResponse.json({ ok: true, data }, { headers: { "Cache-Control": "no-store" } });
});
