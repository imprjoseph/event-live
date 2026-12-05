import { NextRequest } from "next/server";
import { z } from "zod";
import { err, handle, ok, readJson } from "@/lib/http";
import { getMe } from "@/lib/participant";
import { rateLimit } from "@/lib/ratelimit";
import { getEventByCode } from "@/server/events";
import { castVote, getPoll, getTally, pollStatus, resultsVisibleToVoter } from "@/server/polls";

const bodySchema = z.object({
  optionIds: z.array(z.string().regex(/^[0-9a-f-]{36}$/i, "選項已更新，請重新整理後再投")).max(50).optional(),
  rating: z.number().int().optional(),
});

/**
 * 投票：POST /api/e/{code}/polls/{pollId} { optionIds? , rating? }
 * 一人一票由資料庫唯一約束保證；網路重試或連點不會重複計票。
 */
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/e/[code]/polls/[pollId]">) => {
  const { code, pollId } = await ctx.params;
  const event = await getEventByCode(code);
  if (!event) throw err.notFound("找不到這個活動");
  if (!event.modules.poll) throw err.bad("此活動未開放投票", "poll_disabled");
  if (event.status === "ended") throw err.bad("活動已結束", "event_ended");
  const me = await getMe(event.id, req.headers.get("x-participant-token"));
  if (!me) throw err.auth("請先完成簽到");
  await rateLimit(`vote:p:${me.id}`, 30, 60);

  const poll = await getPoll(event.id, pollId);
  if (!poll) throw err.notFound("找不到這個投票");
  const body = bodySchema.parse(await readJson(req));
  const r = await castVote(event, poll, me.id, body);
  const status = pollStatus(poll);
  const results = resultsVisibleToVoter(poll, status, true) ? await getTally(poll) : null;
  return ok({ status: r.status, vote: r.vote, results });
});
