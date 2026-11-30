import { NextRequest } from "next/server";
import { handle, ok } from "@/lib/http";
import { requireScreen, screenSnapshot } from "@/server/screen";

export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/screen/[code]/snapshot">) => {
  const { code } = await ctx.params;
  const event = await requireScreen(code, req.nextUrl.searchParams.get("t"));
  return ok(await screenSnapshot(event), { headers: { "Cache-Control": "no-store" } });
});
