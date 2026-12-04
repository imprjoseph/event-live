import { NextRequest } from "next/server";
import { and, count, eq, lt, or, lte } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { booths, stamps } from "@/db/schema";
import { err, handle, ok, readJson } from "@/lib/http";
import { getMe } from "@/lib/participant";
import { assertUnderLimit, rateLimit } from "@/lib/ratelimit";
import { publish } from "@/lib/realtime";
import { safeEqual } from "@/lib/crypto";
import { effectiveGoal, getBoothByPublicCode } from "@/server/booths";
import { getEventByCode } from "@/server/events";

const bodySchema = z.object({
  booth: z.string().trim().regex(/^[a-z0-9]{4,16}$/i, "攤位代碼格式錯誤"),
  code: z.string().trim().regex(/^\d{4}$/, "請輸入 4 位數字驗證碼").optional(),
});

/**
 * 集章：POST /api/e/{code}/stamps { booth, code? }
 * - 同一攤只能集一次：資料庫唯一約束 (booth_id, participant_id)，重複送出回傳 already=true
 * - 驗證碼錯誤有次數限制，防止暴力猜測
 */
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/e/[code]/stamps">) => {
  const { code } = await ctx.params;
  const event = await getEventByCode(code);
  if (!event) throw err.notFound("找不到這個活動");
  if (!event.boothsEnabled) throw err.bad("此活動未開放集章", "booths_disabled");
  if (event.status === "ended") throw err.bad("活動已結束，集章已截止", "event_ended");

  const me = await getMe(event.id, req.headers.get("x-participant-token"));
  if (!me) throw err.auth("請先完成簽到");
  await rateLimit(`stamp:p:${me.id}`, 30, 60);

  const body = bodySchema.parse(await readJson(req));
  const booth = await getBoothByPublicCode(event.id, body.booth);
  if (!booth) throw err.notFound("找不到這個攤位，請重新掃描 QR Code");

  const db = await getDb();
  const already = await db
    .select({ id: stamps.id })
    .from(stamps)
    .where(and(eq(stamps.boothId, booth.id), eq(stamps.participantId, me.id)))
    .limit(1);

  if (!already[0]) {
    if (booth.verifyMode === "code") {
      if (!body.code) throw err.bad("請輸入攤位驗證碼", "code_required");
      // 先檢查是否已達猜錯上限，達上限後即使猜對也不放行
      await assertUnderLimit(`stamp:guess:${me.id}:${booth.id}`, 6, 600);
      if (!safeEqual(body.code, booth.verifyCode)) {
        await rateLimit(`stamp:guess:${me.id}:${booth.id}`, 6, 600);
        throw err.bad("驗證碼不正確，請向攤位人員確認", "wrong_code");
      }
    } else if (booth.verifyMode === "staff") {
      throw err.forbidden("此攤位需由工作人員協助集章");
    }
  }

  const inserted = already[0]
    ? []
    : await db
        .insert(stamps)
        .values({ eventId: event.id, boothId: booth.id, participantId: me.id, method: booth.verifyMode })
        .onConflictDoNothing()
        .returning({ id: stamps.id, createdAt: stamps.createdAt });
  const isNew = inserted.length > 0;

  const [mine, boothCount] = await Promise.all([
    db.select({ n: count() }).from(stamps).where(eq(stamps.participantId, me.id)).then((r) => r[0]?.n ?? 0),
    db.select({ n: count() }).from(booths).where(eq(booths.eventId, event.id)).then((r) => r[0]?.n ?? 0),
  ]);
  const goal = effectiveGoal(event.stampGoal, boothCount);
  // 「剛好集滿」以這枚章的先後順序判斷：同一人同時在多攤集章時，也只有第 goal 枚會觸發
  let completedNow = false;
  if (isNew && mine >= goal) {
    const s = inserted[0];
    const order = await db
      .select({ n: count() })
      .from(stamps)
      .where(
        and(
          eq(stamps.participantId, me.id),
          or(lt(stamps.createdAt, s.createdAt), and(eq(stamps.createdAt, s.createdAt), lte(stamps.id, s.id))),
        ),
      )
      .then((r) => r[0]?.n ?? 0);
    completedNow = order === goal;
  }

  if (isNew) {
    void publish(event.id, "stamp.awarded", { boothId: booth.id, completed: completedNow }).catch((e) =>
      console.error("[stamps] publish failed", e),
    );
  }
  return ok({ stamped: isNew, already: !isNew, count: mine, goal, boothCount, completedNow });
});
