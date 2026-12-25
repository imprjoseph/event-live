import "server-only";
import { safeEqual } from "@/lib/crypto";
import { err } from "@/lib/http";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { getDb } from "@/db";
import { drawResults, draws, participants, type Scene } from "@/db/schema";
import { boothSummary, effectiveGoal, listBooths } from "./booths";
import { ANIMATION_LABEL, POOL_LABEL, eligibleIds, getPrize, pickRandom } from "./draw";
import { currentOnsiteCode } from "@/lib/onsite-code";
import { onsiteCount } from "./onsite";
import { pollSnapshot } from "./polls";
import { quizSnapshot } from "./quiz";
import { checkinCount, getEventByCode, getState, onlineCount, recentCheckins, type EventRow } from "./events";

export async function requireScreen(code: string, token: string | null): Promise<EventRow> {
  const event = await getEventByCode(code);
  if (!event || !token || !safeEqual(token, event.screenToken)) throw err.forbidden("大螢幕連結無效");
  return event;
}

export async function screenSnapshot(event: EventRow) {
  const state0 = await getState(event.id);
  const [state, count, online, wall, booths, draw, verified, poll, quiz] = await Promise.all([
    Promise.resolve(state0),
    checkinCount(event.id),
    onlineCount(event.id),
    recentCheckins(event.id, 80),
    event.boothsEnabled
      ? listBooths(event.id).then((l) => boothSummary(event.id, effectiveGoal(event.stampGoal, l.length)))
      : Promise.resolve(null),
    drawSnapshot(event, state0.scene),
    event.modules.onsite ? onsiteCount(event.id) : Promise.resolve(0),
    pollSnapshot(event, state0.scene),
    quizSnapshot(event, state0.scene),
  ]);
  // 大螢幕在會場內，可以顯示報到碼（動態碼到期前由前端重抓快照）
  const code = event.modules.onsite ? currentOnsiteCode(event) : null;
  return {
    event: {
      id: event.id,
      code: event.code,
      name: event.name,
      tagline: event.tagline,
      mode: event.mode,
      venue: event.venue,
      startsAt: event.startsAt?.getTime() ?? null,
      themeColor: event.themeColor,
      logoUrl: event.logoUrl,
    },
    scene: state.scene,
    version: state.version,
    count,
    online,
    wall,
    booths,
    draw,
    poll,
    quiz: quiz.quiz,
    leaderboard: quiz.leaderboard,
    onsite: code ? { ...code, verified, serverTime: Date.now() } : null,
  };
}

export type ScreenSnapshot = Awaited<ReturnType<typeof screenSnapshot>>;

export type ScreenPerson = { id: string; name: string; avatar: string; seq?: number | null };

/** 抽獎畫面資料：獎項、最近一次抽獎的得主，以及給動畫用的資格者暱稱樣本 */
async function drawSnapshot(event: EventRow, scene: Scene) {
  if (scene.type !== "draw" || !event.modules.draw) return null;
  const prize = await getPrize(event.id, scene.prizeId);
  if (!prize) return null;
  const db = await getDb();
  const [pool, lastDraw, current] = await Promise.all([
    eligibleIds(db, event, prize),
    db.select().from(draws).where(eq(draws.prizeId, prize.id)).orderBy(desc(draws.createdAt)).limit(1),
    db
      .select({
        id: participants.id,
        name: participants.displayName,
        avatar: participants.avatar,
        seq: participants.seq,
        drawId: drawResults.drawId,
        rank: drawResults.rank,
      })
      .from(drawResults)
      .innerJoin(participants, eq(participants.id, drawResults.participantId))
      .where(and(eq(drawResults.prizeId, prize.id), eq(drawResults.status, "won")))
      .orderBy(desc(drawResults.createdAt), drawResults.rank),
  ]);
  const sampleIds = pickRandom(pool, 40);
  const sample = sampleIds.length
    ? await db
        .select({ id: participants.id, name: participants.displayName, avatar: participants.avatar })
        .from(participants)
        .where(inArray(participants.id, sampleIds))
    : [];
  const last = lastDraw[0] ?? null;
  const latestWinners = last ? current.filter((w) => w.drawId === last.id).sort((a, b) => a.rank - b.rank) : [];
  const backupCount = last
    ? await db
        .select({ id: drawResults.id })
        .from(drawResults)
        .where(and(eq(drawResults.drawId, last.id), eq(drawResults.status, "backup"), ne(drawResults.status, "revoked")))
        .then((r) => r.length)
    : 0;
  const strip = (p: { id: string; name: string; avatar: string }): ScreenPerson => ({ id: p.id, name: p.name, avatar: p.avatar });
  return {
    prize: {
      id: prize.id,
      name: prize.name,
      emoji: prize.emoji,
      quantity: prize.quantity,
      animation: prize.animation,
      animationLabel: ANIMATION_LABEL[prize.animation],
      poolLabel: POOL_LABEL[prize.pool],
    },
    won: current.length,
    poolSize: pool.length,
    latest: last ? { drawId: last.id, at: last.createdAt.getTime(), winners: latestWinners.map(strip), backups: backupCount } : null,
    allWinners: current.map(strip),
    sample: sample.map(strip),
  };
}
