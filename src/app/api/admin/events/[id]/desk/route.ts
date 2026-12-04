import { NextRequest } from "next/server";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { requireEventRole } from "@/lib/auth";
import { clientIp, err, handle, ok, readJson } from "@/lib/http";
import { forgetParticipant } from "@/lib/participant";
import { publish } from "@/lib/realtime";
import { claimResult, parsePassCode } from "@/server/draw";
import { deskPerson, deskSearch, verifyParticipant } from "@/server/desk";
import { getEventById } from "@/server/events";

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("scan"), pass: z.string().max(200), autoVerify: z.boolean().default(false) }),
  z.object({ action: z.literal("search"), q: z.string().max(40) }),
  z.object({ action: z.literal("verify"), participantId: z.uuid() }),
  z.object({ action: z.literal("claim"), participantId: z.uuid(), resultId: z.uuid() }),
]);

/**
 * 報到／領獎台（工作人員以上）：POST /api/admin/events/{id}/desk
 * scan=掃描通行 QR、search=手動搜尋、verify=現場報到、claim=發放獎品
 */
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/admin/events/[id]/desk">) => {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw err.notFound();
  // 只接受同源請求（cookie 驗證的寫入 API）
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) throw err.forbidden("來源不正確");
  const { admin } = await requireEventRole(id, "staff");
  const event = await getEventById(id);
  if (!event) throw err.notFound();
  if (!event.modules.desk) throw err.bad("此活動未開啟「現場報到／領獎」模組", "desk_disabled");
  const body = bodySchema.parse(await readJson(req));
  const actor = { type: "admin" as const, id: admin.id, name: admin.name };
  const ip = await clientIp();

  switch (body.action) {
    case "scan": {
      const pid = parsePassCode(body.pass);
      if (!pid) throw err.bad("這不是本系統的通行 QR，請參加者打開手機上的「我的通行 QR」", "bad_pass");
      let person = await deskPerson(event.id, pid);
      if (!person) throw err.notFound("這個通行 QR 不屬於本活動");
      let justVerified = false;
      if (body.autoVerify && !person.verifiedAt) {
        await verifyParticipant(event.id, pid, admin.name);
        forgetParticipant(pid);
        await audit(event.id, actor, "desk.verify", { participantId: pid, via: "scan" }, ip);
        void publish(event.id, "event.updated", {});
        person = await deskPerson(event.id, pid);
        justVerified = true;
      }
      return ok({ people: [person], justVerified });
    }
    case "search":
      return ok({ people: await deskSearch(event.id, body.q), justVerified: false });
    case "verify": {
      const done = await verifyParticipant(event.id, body.participantId, admin.name);
      if (!done) throw err.notFound("找不到參加者");
      forgetParticipant(body.participantId);
      await audit(event.id, actor, "desk.verify", { participantId: body.participantId, via: "manual" }, ip);
      void publish(event.id, "event.updated", {});
      return ok({ people: [await deskPerson(event.id, body.participantId)], justVerified: true });
    }
    case "claim": {
      const person = await deskPerson(event.id, body.participantId);
      const win = person?.wins.find((w) => w.resultId === body.resultId);
      if (!person || !win) throw err.notFound("找不到這筆中獎紀錄");
      if (win.status !== "won") throw err.conflict("備取尚未遞補，不能領獎", "not_winner");
      const claimed = await claimResult(event.id, body.resultId, admin.name);
      if (!claimed) {
        throw err.conflict(`這個獎項已經領過了（${win.claimedBy ?? ""}）`, "already_claimed");
      }
      await audit(event.id, actor, "desk.claim", { participantId: person.id, resultId: body.resultId, prize: win.prize }, ip);
      return ok({ people: [await deskPerson(event.id, body.participantId)], justVerified: false });
    }
  }
});
