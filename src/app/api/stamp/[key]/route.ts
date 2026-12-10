import { NextRequest } from "next/server";
import { count, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { stamps } from "@/db/schema";
import { audit } from "@/lib/audit";
import { clientIp, err, handle, ok, readJson } from "@/lib/http";
import { rateLimit } from "@/lib/ratelimit";
import { publish } from "@/lib/realtime";
import { awardStamp, getBoothByStaffKey, staffGuest, staffSearch, type BoothRow } from "@/server/booths";
import { parsePassCode } from "@/server/draw";
import { getEventById } from "@/server/events";
import { parseTicketCode } from "@/server/registrations";

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("scan"), pass: z.string().max(200) }),
  z.object({ action: z.literal("search"), q: z.string().max(30) }),
  z.object({ action: z.literal("stamp"), participantId: z.uuid() }),
]);

async function load(key: string) {
  const booth = await getBoothByStaffKey(key);
  if (!booth) throw err.notFound("這個工作人員連結已失效，請向主辦單位索取新連結");
  const event = await getEventById(booth.eventId);
  if (!event) throw err.notFound("找不到活動");
  return { booth, event };
}

const boothVisits = async (b: BoothRow) => {
  const db = await getDb();
  return db.select({ n: count() }).from(stamps).where(eq(stamps.boothId, b.id)).then((r) => r[0]?.n ?? 0);
};

/** 攤位工作人員頁面的基本資料：GET /api/stamp/{key} */
export const GET = handle(async (_req: NextRequest, ctx: RouteContext<"/api/stamp/[key]">) => {
  const { key } = await ctx.params;
  await rateLimit(`staffstamp:ip:${await clientIp()}`, 300, 60);
  const { booth, event } = await load(key);
  return ok({
    booth: { name: booth.name, emoji: booth.emoji, verifyMode: booth.verifyMode },
    event: { name: event.name, open: event.boothsEnabled && event.status !== "ended" && !event.anonymizedAt },
    visits: await boothVisits(booth),
  });
});

/**
 * 攤位工作人員代為集章（不需登入，憑攤位專屬連結）：POST /api/stamp/{key}
 * scan=掃來賓的個人 QR 並直接蓋章、search=以序號或暱稱查詢、stamp=對查到的人蓋章
 * 只能幫這一攤集章；同一人同一攤只會有一枚章（資料庫唯一約束）。
 */
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/stamp/[key]">) => {
  const { key } = await ctx.params;
  const ip = await clientIp();
  await rateLimit(`staffstamp:ip:${ip}`, 300, 60);
  const { booth, event } = await load(key);
  if (!event.boothsEnabled) throw err.bad("此活動未開放集章", "booths_disabled");
  if (event.status === "ended") throw err.bad("活動已結束，集章已截止", "event_ended");
  if (event.anonymizedAt) throw err.bad("活動資料已清除，無法集章", "event_anonymized");
  await rateLimit(`staffstamp:booth:${booth.id}`, 240, 60);
  const body = bodySchema.parse(await readJson(req));

  const stamp = async (participantId: string, via: "scan" | "search") => {
    const guest = await staffGuest(event.id, booth.id, participantId);
    if (!guest) throw err.notFound("這個 QR 不屬於本活動，請來賓確認是在這個活動簽到的");
    const r = await awardStamp(event, booth.id, participantId, "staff");
    if (r.stamped) {
      await audit(event.id, { type: "staff", name: `${booth.emoji} ${booth.name}` }, "booth.staff_stamp", { boothId: booth.id, participantId, via }, ip);
      void publish(event.id, "stamp.awarded", { boothId: booth.id, completed: r.completedNow }).catch((e) => console.error("[staff-stamp] publish failed", e));
    }
    return ok({ guest: { ...guest, stamped: true, count: r.count }, result: r, visits: await boothVisits(booth) });
  };

  switch (body.action) {
    case "scan": {
      const pid = parsePassCode(body.pass);
      if (!pid) {
        if (parseTicketCode(body.pass)) throw err.bad("這是報名提醒信的 QR，請來賓先簽到，再出示手機上的「我的集章 QR」", "ticket_not_pass");
        throw err.bad("這不是來賓的集章 QR，請來賓打開手機集章卡上的「我的集章 QR」", "bad_pass");
      }
      return stamp(pid, "scan");
    }
    case "search":
      return ok({ guests: await staffSearch(event.id, booth.id, body.q) });
    case "stamp":
      return stamp(body.participantId, "search");
  }
});
