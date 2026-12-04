import { NextRequest } from "next/server";
import { z } from "zod";
import { clientIp, err, handle, ok, readJson } from "@/lib/http";
import { participantToken, setParticipantCookie } from "@/lib/participant";
import { rateLimit } from "@/lib/ratelimit";
import { getEventByCode } from "@/server/events";
import { ensureParticipant, getRegistration, parseTicketCode } from "@/server/registrations";

const bodySchema = z.object({ ticket: z.string().max(200) });

/** 從提醒信的個人連結登入：依報名資料建立（或取回）參與者，免填簽到表單 */
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/e/[code]/ticket">) => {
  const { code } = await ctx.params;
  await rateLimit(`ticket:ip:${await clientIp()}`, 60, 60);
  const event = await getEventByCode(code);
  if (!event) throw err.notFound("找不到這個活動");
  if (event.status === "ended") throw err.bad("活動已結束", "event_ended");
  const body = bodySchema.parse(await readJson(req));
  const regId = parseTicketCode(body.ticket);
  const reg = regId ? await getRegistration(event.id, regId) : null;
  if (!reg) throw err.notFound("這個報名連結無效，請改用一般簽到");
  const { participant } = await ensureParticipant(event, reg);
  const token = participantToken(participant);
  await setParticipantCookie(event.id, token);
  return ok({ token, participantId: participant.id });
});
