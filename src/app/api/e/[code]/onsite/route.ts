import { NextRequest } from "next/server";
import { z } from "zod";
import { clientIp, err, handle, ok, readJson } from "@/lib/http";
import { checkOnsiteCode } from "@/lib/onsite-code";
import { getMe } from "@/lib/participant";
import { assertUnderLimit, rateLimit } from "@/lib/ratelimit";
import { getEventByCode } from "@/server/events";
import { ONSITE_GUESS, announceOnsite, selfVerify } from "@/server/onsite";

const bodySchema = z.object({ code: z.string().trim().regex(/^\d{4}$/, "請輸入 4 位數字報到碼") });

/**
 * 現場自助報到：POST /api/e/{code}/onsite { code }
 * 已簽到的參與者輸入現場公布的報到碼即完成報到；重複送出回傳 already=true。
 */
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/e/[code]/onsite">) => {
  const { code } = await ctx.params;
  const event = await getEventByCode(code);
  if (!event) throw err.notFound("找不到這個活動");
  if (!event.modules.onsite) throw err.bad("此活動未開放現場自助報到", "onsite_disabled");
  if (event.status === "ended") throw err.bad("活動已結束，報到已截止", "event_ended");

  const me = await getMe(event.id, req.headers.get("x-participant-token"), { fresh: true });
  if (!me) throw err.auth("請先完成簽到");
  if (me.verifiedAt) return ok({ already: true, verifiedAt: me.verifiedAt.getTime() });

  const body = bodySchema.parse(await readJson(req));
  const ip = await clientIp();
  const { perKey, perIp, windowSec } = ONSITE_GUESS;
  await assertUnderLimit(`onsite:guess:p:${me.id}`, perKey, windowSec);
  await assertUnderLimit(`onsite:guess:ip:${ip}`, perIp, windowSec);
  if (!checkOnsiteCode(event, body.code)) {
    await rateLimit(`onsite:guess:p:${me.id}`, perKey, windowSec);
    await rateLimit(`onsite:guess:ip:${ip}`, perIp, windowSec);
    throw err.bad("報到碼不正確，請看大螢幕或現場公告的報到碼", "wrong_onsite_code");
  }

  const r = await selfVerify(event.id, me.id);
  if (!r) throw err.auth("請先完成簽到");
  if (r.isNew) await announceOnsite(event.id, me.id, r.verifiedAt);
  return ok({ already: !r.isNew, verifiedAt: r.verifiedAt.getTime() });
});
