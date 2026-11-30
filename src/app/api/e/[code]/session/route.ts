import { NextRequest } from "next/server";
import { err, handle, ok } from "@/lib/http";
import { getMe, participantToken, setParticipantCookie } from "@/lib/participant";
import { getEventByCode } from "@/server/events";

/**
 * Cookie 遺失時，以 localStorage 備份的 token 恢復身分（x-participant-token header）。
 * 成功會重新寫入 httpOnly cookie。
 */
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/e/[code]/session">) => {
  const { code } = await ctx.params;
  const event = await getEventByCode(code);
  if (!event) throw err.notFound();
  const me = await getMe(event.id, req.headers.get("x-participant-token"));
  if (!me) throw err.auth("尚未簽到");
  const token = participantToken(me);
  await setParticipantCookie(event.id, token);
  return ok({ participantId: me.id, token });
});
