import { NextRequest } from "next/server";
import { z } from "zod";
import { err, handle, ok, readJson } from "@/lib/http";
import { getMe } from "@/lib/participant";
import { rateLimit } from "@/lib/ratelimit";
import { getEventByCode } from "@/server/events";
import { getQuestion, submitAnswer } from "@/server/quiz";

const bodySchema = z.object({
  choice: z.array(z.string().regex(/^[a-z0-9]{1,16}$/i, "題目已更新，請重新整理後再作答")).min(1, "請選擇答案").max(10),
});

/**
 * 作答：POST /api/e/{code}/quiz/{questionId} { choice: [...] }
 * 每人每題一次（資料庫唯一約束）；耗時以伺服器時間計算，回應不含對錯。
 */
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/e/[code]/quiz/[questionId]">) => {
  const { code, questionId } = await ctx.params;
  const event = await getEventByCode(code);
  if (!event) throw err.notFound("找不到這個活動");
  if (!event.modules.quiz) throw err.bad("此活動未開放問答", "quiz_disabled");
  if (event.status === "ended") throw err.bad("活動已結束", "event_ended");
  const me = await getMe(event.id, req.headers.get("x-participant-token"));
  if (!me) throw err.auth("請先完成簽到");
  await rateLimit(`quiz:p:${me.id}`, 30, 60);
  const q = await getQuestion(event.id, questionId);
  if (!q) throw err.notFound("找不到這一題");
  const body = bodySchema.parse(await readJson(req));
  const r = await submitAnswer(event, q, me.id, body.choice);
  return ok(r);
});
