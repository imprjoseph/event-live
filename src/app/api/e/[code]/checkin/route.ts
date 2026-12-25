import { NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { participants, registrations, roster } from "@/db/schema";
import { audit } from "@/lib/audit";
import { verifyPassword } from "@/lib/auth";
import { isValidAvatar } from "@/lib/avatars";
import { checkinBodySchema, validateCheckinFields } from "@/lib/checkin-validate";
import { ApiError, clientIp, err, handle, ok, readJson } from "@/lib/http";
import { getMe, identityHash, participantToken, setParticipantCookie } from "@/lib/participant";
import { checkOnsiteCode } from "@/lib/onsite-code";
import { assertUnderLimit, rateLimit } from "@/lib/ratelimit";
import { publish } from "@/lib/realtime";
import { checkinCount, getEventByCode, invalidateEventCache } from "@/server/events";
import { insertParticipant } from "@/server/participants";
import { linkRegistration } from "@/server/registrations";
import { ONSITE_GUESS, SELF_CHECKIN, announceOnsite, selfVerify } from "@/server/onsite";

export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/e/[code]/checkin">) => {
  const { code } = await ctx.params;
  const ip = await clientIp();
  // 會場 Wi-Fi／公司 NAT 時全場共用一個 IP，開場 1 分鐘內可能湧入數百人；
  // 重複簽到由資料庫唯一約束擋下，這裡只防止腳本大量洗資料
  await rateLimit(`checkin:ip:${ip}`, 600, 60);

  const event = await getEventByCode(code);
  if (!event) throw err.notFound("找不到這個活動，請確認 QR Code 是否正確");
  if (event.status === "ended") throw err.bad("活動已結束，感謝參與！", "event_ended");

  const body = checkinBodySchema.parse(await readJson(req));

  // 已簽到（重新整理／重複送出）：直接回傳既有身分
  const existingMe = await getMe(event.id, req.headers.get("x-participant-token"));
  if (existingMe) {
    return ok({ participantId: existingMe.id, token: participantToken(existingMe), restored: true });
  }

  if (event.accessPasswordHash) {
    if (!body.password || !(await verifyPassword(body.password, event.accessPasswordHash))) {
      await rateLimit(`checkin:pw:${ip}`, 10, 60);
      throw err.bad("活動密碼不正確", "wrong_password");
    }
  }

  if (!isValidAvatar(body.avatar)) throw err.bad("請選擇頭像");
  const v = validateCheckinFields(event.checkinFields, body.fields);
  if (!v.ok) throw err.bad(v.message, `field:${v.field}`);

  const idHash = identityHash(event.id, event.checkinFields, v.values);
  const db = await getDb();

  // 現場報到頁：簽到與報到一次完成。報到碼錯誤時不建立資料，讓使用者修正後重送
  const onsite = !!body.onsiteCode;
  if (onsite) {
    if (!event.modules.onsite) throw err.bad("此活動未開放現場自助報到", "onsite_disabled");
    const { perKey, perIp, windowSec } = ONSITE_GUESS;
    await assertUnderLimit(`onsite:guess:id:${idHash}`, perKey, windowSec);
    await assertUnderLimit(`onsite:guess:ip:${ip}`, perIp, windowSec);
    if (!checkOnsiteCode(event, body.onsiteCode!)) {
      await rateLimit(`onsite:guess:id:${idHash}`, perKey, windowSec);
      await rateLimit(`onsite:guess:ip:${ip}`, perIp, windowSec);
      throw err.bad("報到碼不正確，請看大螢幕或現場公告的報到碼", "wrong_onsite_code");
    }
  }

  if (event.requireRoster) {
    // 只限已報名者：比對匯入的報名名單（舊版 roster 名單也接受）
    const [reg, legacy] = await Promise.all([
      db
        .select({ id: registrations.id })
        .from(registrations)
        .where(and(eq(registrations.eventId, event.id), eq(registrations.identityHash, idHash)))
        .limit(1),
      db
        .select({ id: roster.id })
        .from(roster)
        .where(and(eq(roster.eventId, event.id), eq(roster.identityHash, idHash)))
        .limit(1),
    ]);
    if (!reg[0] && !legacy[0]) throw err.forbidden("報名名單中找不到您的資料，請確認姓名與手機和報名時相同，或洽服務台");
  }

  // 依唯一約束 (event_id, identity_hash) 防止重複簽到，並配發報到序號
  const created = await insertParticipant(
    {
      eventId: event.id,
      identityHash: idHash,
      displayName: body.displayName,
      avatar: body.avatar,
      fields: v.values,
      ...(onsite ? { verifiedAt: new Date(), verifiedBy: SELF_CHECKIN } : {}),
    },
    event.checkinFields,
  ).catch((e) => {
    // 這台機器的活動快取是舊的：清掉，讓重新送出時用新欄位
    if (e instanceof ApiError && e.code === "checkin_fields_changed") invalidateEventCache(event.code);
    throw e;
  });

  if (created) {
    const p = created;
    const token = participantToken(p);
    await setParticipantCookie(event.id, token);
    const n = await checkinCount(event.id);
    await publish(event.id, "checkin.created", {
      participant: { id: p.id, name: p.displayName, avatar: p.avatar, at: p.checkedInAt.getTime() },
      count: n,
    });
    if (onsite && p.verifiedAt) await announceOnsite(event.id, p.id, p.verifiedAt);
    if (event.modules.reg) await linkRegistration(event.id, p.id, idHash);
    return ok({ participantId: p.id, token, restored: false });
  }

  // 已簽到過（換手機或清除瀏覽器資料）：以相同身分資料恢復
  const existing = (
    await db
      .select()
      .from(participants)
      .where(and(eq(participants.eventId, event.id), eq(participants.identityHash, idHash)))
      .limit(1)
  )[0];
  if (!existing) throw err.conflict("簽到失敗，請再試一次");
  await rateLimit(`checkin:restore:${existing.id}`, 10, 300);
  const token = participantToken(existing);
  await setParticipantCookie(event.id, token);
  await audit(event.id, { type: "participant", id: existing.id, name: existing.displayName }, "participant.restore", {}, ip);
  if (onsite) {
    const r = await selfVerify(event.id, existing.id);
    if (r?.isNew) await announceOnsite(event.id, existing.id, r.verifiedAt);
  }
  return ok({ participantId: existing.id, token, restored: true });
});
