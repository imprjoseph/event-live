import { NextRequest } from "next/server";
import { requireEventRole } from "@/lib/auth";
import { err, handle, ok } from "@/lib/http";
import { currentOnsiteCode } from "@/lib/onsite-code";
import { getEventById } from "@/server/events";
import { onsiteStats } from "@/server/onsite";

/** 目前的現場報到碼與報到人數（後台與入口看板輪詢用，staff 以上） */
export const GET = handle(async (_req: NextRequest, ctx: RouteContext<"/api/admin/events/[id]/onsite-code">) => {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw err.notFound();
  await requireEventRole(id, "staff");
  const event = await getEventById(id);
  if (!event) throw err.notFound();
  if (!event.modules.onsite) throw err.bad("此活動未開啟現場自助報到", "onsite_disabled");
  const stats = await onsiteStats(event.id);
  return ok(
    { ...currentOnsiteCode(event), rotating: event.onsiteRotating, serverTime: Date.now(), stats },
    { headers: { "Cache-Control": "no-store" } },
  );
});
