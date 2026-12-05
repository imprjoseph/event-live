import { NextRequest } from "next/server";
import { err, handle, ok } from "@/lib/http";
import { quizScreenData } from "@/server/quiz";
import { requireScreen } from "@/server/screen";

/** 大螢幕：只抓題目狀態與作答人數，GET /api/screen/{code}/quiz?t={token}&id={questionId} */
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/screen/[code]/quiz">) => {
  const { code } = await ctx.params;
  const event = await requireScreen(code, req.nextUrl.searchParams.get("t"));
  if (!event.modules.quiz) throw err.bad("此活動未開放問答", "quiz_disabled");
  const data = await quizScreenData(event, req.nextUrl.searchParams.get("id") ?? "");
  if (!data) throw err.notFound("找不到這一題");
  return ok(data, { headers: { "Cache-Control": "no-store" } });
});
