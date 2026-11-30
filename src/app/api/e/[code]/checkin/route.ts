import { NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { participants, roster } from "@/db/schema";
import { audit } from "@/lib/audit";
import { verifyPassword } from "@/lib/auth";
import { isValidAvatar } from "@/lib/avatars";
import { checkinBodySchema, validateCheckinFields } from "@/lib/checkin-validate";
import { clientIp, err, handle, ok, readJson } from "@/lib/http";
import { getMe, identityHash, participantToken, setParticipantCookie } from "@/lib/participant";
import { rateLimit } from "@/lib/ratelimit";
import { publish } from "@/lib/realtime";
import { checkinCount, getEventByCode } from "@/server/events";

export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/e/[code]/checkin">) => {
  const { code } = await ctx.params;
  const ip = await clientIp();
  // 同一 IP（例如公司 NAT）可能有很多人，上限放寬；主要防止腳本洗資料
  await rateLimit(`checkin:ip:${ip}`, 120, 60);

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

  if (event.requireRoster) {
    const r = await db
      .select({ id: roster.id })
      .from(roster)
      .where(and(eq(roster.eventId, event.id), eq(roster.identityHash, idHash)))
      .limit(1);
    if (!r[0]) throw err.forbidden("名單中找不到您的資料，請洽服務台");
  }

  // 依唯一約束 (event_id, identity_hash) 防止重複簽到
  const inserted = await db
    .insert(participants)
    .values({
      eventId: event.id,
      identityHash: idHash,
      displayName: body.displayName,
      avatar: body.avatar,
      fields: v.values,
    })
    .onConflictDoNothing({ target: [participants.eventId, participants.identityHash] })
    .returning();

  if (inserted[0]) {
    const p = inserted[0];
    const token = participantToken(p);
    await setParticipantCookie(event.id, token);
    const n = await checkinCount(event.id);
    await publish(event.id, "checkin.created", {
      participant: { id: p.id, name: p.displayName, avatar: p.avatar, at: p.checkedInAt.getTime() },
      count: n,
    });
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
  return ok({ participantId: existing.id, token, restored: true });
});
