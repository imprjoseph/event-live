import { NextRequest, NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { participants } from "@/db/schema";
import { err, handle } from "@/lib/http";
import { getMe, patchParticipantCache } from "@/lib/participant";
import { getEventByCode, getState } from "@/server/events";
import { myWinCount } from "@/server/draw";

/**
 * 手機端輕量輪詢：GET /api/e/{code}/state?v={已知版本}
 * 版本未變時只回 { changed:false }，資料量極小。
 */
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/e/[code]/state">) => {
  const { code } = await ctx.params;
  const event = await getEventByCode(code);
  if (!event) throw err.notFound();
  const me = await getMe(event.id, req.headers.get("x-participant-token"));
  if (!me) throw err.auth("尚未簽到");

  // 更新最後上線時間（30 秒內不重複寫入，降低資料庫負擔）
  if (Date.now() - me.lastSeenAt.getTime() > 30_000) {
    patchParticipantCache(me.id, { lastSeenAt: new Date() });
    // 不等待寫入完成，避免拖慢回應；失敗只影響「在線人數」統計
    void getDb()
      .then((db) => db.update(participants).set({ lastSeenAt: sql`now()` }).where(eq(participants.id, me.id)))
      .catch((e) => console.error("[state] lastSeen update failed", e));
  }

  const known = Number(req.nextUrl.searchParams.get("v") ?? -1);
  const state = await getState(event.id);
  const headers = { "Cache-Control": "no-store" };
  if (known === state.version) return NextResponse.json({ ok: true, data: { changed: false, version: state.version } }, { headers });
  // 只有版本變動時才查中獎數（抽獎、取消、遞補都會遞增版本）
  const wins = event.modules.draw ? await myWinCount(me.id) : 0;
  return NextResponse.json(
    { ok: true, data: { changed: true, version: state.version, scene: state.scene, status: event.status, wins } },
    { headers },
  );
});
