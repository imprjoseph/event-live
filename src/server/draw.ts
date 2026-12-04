import "server-only";
import { randomInt } from "node:crypto";
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, notExists, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { booths, drawResults, draws, participants, prizes, stamps, type DrawAnimation, type PrizePool } from "@/db/schema";
import { err } from "@/lib/http";
import { hmac, safeEqual, sha256 } from "@/lib/crypto";
import { effectiveGoal } from "./booths";
import type { EventRow } from "./events";

export type PrizeRow = typeof prizes.$inferSelect;

export const POOL_LABEL: Record<PrizePool, string> = {
  all: "所有簽到者",
  verified: "現場報到者",
  stamps: "集章達標者",
};
export const ANIMATION_LABEL: Record<DrawAnimation, string> = {
  box: "摸彩箱",
  balls: "彩球機",
  slot: "拉霸機",
};

/* ------------------------------------------------------------------ */
/* 個人通行碼（報到／領獎用 QR）：不含個資，只有參加者 id 與簽章          */
/* ------------------------------------------------------------------ */

export function passCode(participantId: string) {
  return `HL1.${participantId}.${hmac(`pass:${participantId}`).slice(0, 20)}`;
}

export function parsePassCode(code: string): string | null {
  const m = /^HL1\.([0-9a-f-]{36})\.([A-Za-z0-9_-]{20})$/.exec(code.trim());
  if (!m) return null;
  return safeEqual(m[2], hmac(`pass:${m[1]}`).slice(0, 20)) ? m[1] : null;
}

/* ------------------------------------------------------------------ */
/* 獎項與統計                                                          */
/* ------------------------------------------------------------------ */

export type PrizeWithStats = PrizeRow & { won: number; backups: number; revoked: number; claimed: number; remaining: number };

export async function listPrizes(eventId: string): Promise<PrizeWithStats[]> {
  const db = await getDb();
  const [rows, counts] = await Promise.all([
    db.select().from(prizes).where(eq(prizes.eventId, eventId)).orderBy(asc(prizes.sort), asc(prizes.createdAt)),
    db
      .select({
        prizeId: drawResults.prizeId,
        won: sql<number>`count(*) filter (where ${drawResults.status} = 'won')::int`,
        backups: sql<number>`count(*) filter (where ${drawResults.status} = 'backup')::int`,
        revoked: sql<number>`count(*) filter (where ${drawResults.status} = 'revoked')::int`,
        claimed: sql<number>`count(*) filter (where ${drawResults.status} = 'won' and ${drawResults.claimedAt} is not null)::int`,
      })
      .from(drawResults)
      .where(eq(drawResults.eventId, eventId))
      .groupBy(drawResults.prizeId),
  ]);
  const byId = new Map(counts.map((c) => [c.prizeId, c]));
  return rows.map((p) => {
    const c = byId.get(p.id);
    const won = Number(c?.won ?? 0);
    return {
      ...p,
      won,
      backups: Number(c?.backups ?? 0),
      revoked: Number(c?.revoked ?? 0),
      claimed: Number(c?.claimed ?? 0),
      remaining: Math.max(0, p.quantity - won),
    };
  });
}

export async function getPrize(eventId: string, prizeId: string): Promise<PrizeRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(prizeId)) return null;
  const db = await getDb();
  const rows = await db
    .select()
    .from(prizes)
    .where(and(eq(prizes.id, prizeId), eq(prizes.eventId, eventId)))
    .limit(1);
  return rows[0] ?? null;
}

/* ------------------------------------------------------------------ */
/* 資格池                                                              */
/* ------------------------------------------------------------------ */

type Tx = Parameters<Parameters<Awaited<ReturnType<typeof getDb>>["transaction"]>[0]>[0];
type Q = Awaited<ReturnType<typeof getDb>> | Tx;

/** 依獎項條件算出目前可抽的參加者 id（已在此獎項出現過的人一律排除） */
export async function eligibleIds(q: Q, event: EventRow, prize: PrizeRow): Promise<string[]> {
  const conds = [eq(participants.eventId, event.id)];
  if (prize.pool === "verified") conds.push(isNotNull(participants.verifiedAt));
  if (prize.pool === "stamps") {
    const boothCount = await q
      .select({ n: sql<number>`count(*)::int` })
      .from(booths)
      .where(eq(booths.eventId, event.id))
      .then((r) => Number(r[0]?.n ?? 0));
    const goal = effectiveGoal(event.stampGoal, boothCount);
    conds.push(sql`(select count(*) from ${stamps} where ${stamps.participantId} = ${participants.id}) >= ${goal}`);
  }
  conds.push(
    notExists(
      q
        .select({ x: sql`1` })
        .from(drawResults)
        .where(and(eq(drawResults.prizeId, prize.id), eq(drawResults.participantId, participants.id))),
    ),
  );
  if (!prize.allowRepeatWinner) {
    conds.push(
      notExists(
        q
          .select({ x: sql`1` })
          .from(drawResults)
          .where(
            and(
              eq(drawResults.eventId, event.id),
              eq(drawResults.participantId, participants.id),
              eq(drawResults.status, "won"),
            ),
          ),
      ),
    );
  }
  const rows = await q.select({ id: participants.id }).from(participants).where(and(...conds));
  return rows.map((r) => r.id).sort();
}

/** 以 crypto.randomInt 做部分 Fisher–Yates 洗牌，取前 n 個 */
export function pickRandom<T>(items: readonly T[], n: number, rand: (max: number) => number = randomInt): T[] {
  const a = items.slice();
  const k = Math.min(n, a.length);
  for (let i = 0; i < k; i++) {
    const j = i + rand(a.length - i);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, k);
}

/* ------------------------------------------------------------------ */
/* 抽獎                                                                */
/* ------------------------------------------------------------------ */

export type DrawOutcome = { drawId: string; winners: string[]; backups: string[]; poolSize: number; poolHash: string };

/**
 * 在伺服器端抽出正取與備取。
 * 以 transaction + advisory lock 鎖住該獎項，避免兩位操作者同時按下造成超抽；
 * 每次抽獎記錄時間、操作者、資格人數與資格名單雜湊，可事後稽核。
 */
export async function runDraw(opts: {
  event: EventRow;
  prize: PrizeRow;
  count: number;
  backups: number;
  operator: { id: string; name: string };
}): Promise<DrawOutcome> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${opts.prize.id}))`);
    const won = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(drawResults)
      .where(and(eq(drawResults.prizeId, opts.prize.id), eq(drawResults.status, "won")))
      .then((r) => Number(r[0]?.n ?? 0));
    const remaining = opts.prize.quantity - won;
    if (remaining <= 0) throw err.conflict("這個獎項已經全部抽完了", "prize_exhausted");
    const count = Math.min(opts.count, remaining);

    const pool = await eligibleIds(tx, opts.event, opts.prize);
    if (pool.length === 0) throw err.conflict("目前沒有符合資格的人可以抽", "empty_pool");
    const picked = pickRandom(pool, count + opts.backups);
    const winners = picked.slice(0, count);
    const backups = picked.slice(count);
    const poolHash = sha256(pool.join(","));

    const draw = (
      await tx
        .insert(draws)
        .values({
          eventId: opts.event.id,
          prizeId: opts.prize.id,
          operatorId: opts.operator.id,
          operatorName: opts.operator.name,
          poolSize: pool.length,
          poolHash,
          winnerCount: winners.length,
          backupCount: backups.length,
          animation: opts.prize.animation,
        })
        .returning({ id: draws.id })
    )[0];
    await tx.insert(drawResults).values(
      picked.map((pid, i) => ({
        drawId: draw.id,
        eventId: opts.event.id,
        prizeId: opts.prize.id,
        participantId: pid,
        status: (i < winners.length ? "won" : "backup") as "won" | "backup",
        rank: i + 1,
      })),
    );
    return { drawId: draw.id, winners, backups, poolSize: pool.length, poolHash };
  });
}

/** 取消中獎資格（例如不在現場）。已領獎者不可取消。 */
export async function revokeResult(eventId: string, resultId: string, by: string, reason: string) {
  const db = await getDb();
  const rows = await db
    .update(drawResults)
    .set({ status: "revoked", revokedAt: new Date(), revokedBy: by, revokeReason: reason })
    .where(
      and(
        eq(drawResults.id, resultId),
        eq(drawResults.eventId, eventId),
        ne(drawResults.status, "revoked"),
        isNull(drawResults.claimedAt),
      ),
    )
    .returning({ prizeId: drawResults.prizeId, participantId: drawResults.participantId });
  if (!rows[0]) throw err.conflict("此筆紀錄已取消或已領獎，無法取消");
  return rows[0];
}

/** 依備取順位，把最前面的備取遞補為正取（名額有空缺時） */
export async function promoteBackup(event: EventRow, prize: PrizeRow) {
  const db = await getDb();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${prize.id}))`);
    const won = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(drawResults)
      .where(and(eq(drawResults.prizeId, prize.id), eq(drawResults.status, "won")))
      .then((r) => Number(r[0]?.n ?? 0));
    if (won >= prize.quantity) throw err.conflict("名額已滿，不需要遞補");
    // 備取若已在其他獎項中獎、且此獎項不允許重複中獎，則跳過該備取
    const other = sql`exists (select 1 from ${drawResults} o where o.event_id = ${event.id} and o.participant_id = ${drawResults.participantId} and o.status = 'won')`;
    const next = await tx
      .select({ id: drawResults.id, participantId: drawResults.participantId })
      .from(drawResults)
      .innerJoin(draws, eq(draws.id, drawResults.drawId))
      .where(
        and(
          eq(drawResults.prizeId, prize.id),
          eq(drawResults.status, "backup"),
          prize.allowRepeatWinner ? undefined : sql`not ${other}`,
        ),
      )
      .orderBy(asc(draws.createdAt), asc(drawResults.rank))
      .limit(1);
    if (!next[0]) throw err.conflict("沒有可遞補的備取，請直接再抽一次");
    await tx.update(drawResults).set({ status: "won", promotedAt: new Date() }).where(eq(drawResults.id, next[0].id));
    return next[0];
  });
}

/** 領獎：只有正取且尚未領取者可以領，條件式更新保證不會重複領取 */
export async function claimResult(eventId: string, resultId: string, by: string) {
  const db = await getDb();
  const rows = await db
    .update(drawResults)
    .set({ claimedAt: new Date(), claimedBy: by })
    .where(
      and(
        eq(drawResults.id, resultId),
        eq(drawResults.eventId, eventId),
        eq(drawResults.status, "won"),
        isNull(drawResults.claimedAt),
      ),
    )
    .returning({ id: drawResults.id });
  return rows.length > 0;
}

/* ------------------------------------------------------------------ */
/* 查詢                                                                */
/* ------------------------------------------------------------------ */

export type ResultView = {
  id: string;
  prizeId: string;
  participantId: string;
  name: string;
  avatar: string;
  seq: number | null;
  status: "won" | "backup" | "revoked";
  rank: number;
  drawId: string;
  createdAt: Date;
  claimedAt: Date | null;
  claimedBy: string | null;
  revokeReason: string | null;
  promotedAt: Date | null;
};

export async function resultsForEvent(eventId: string, prizeIds?: string[]): Promise<(ResultView & { fields: Record<string, string> })[]> {
  const db = await getDb();
  const conds = [eq(drawResults.eventId, eventId)];
  if (prizeIds?.length) conds.push(inArray(drawResults.prizeId, prizeIds));
  return db
    .select({
      id: drawResults.id,
      prizeId: drawResults.prizeId,
      participantId: drawResults.participantId,
      name: participants.displayName,
      avatar: participants.avatar,
      seq: participants.seq,
      fields: participants.fields,
      status: drawResults.status,
      rank: drawResults.rank,
      drawId: drawResults.drawId,
      createdAt: drawResults.createdAt,
      claimedAt: drawResults.claimedAt,
      claimedBy: drawResults.claimedBy,
      revokeReason: drawResults.revokeReason,
      promotedAt: drawResults.promotedAt,
    })
    .from(drawResults)
    .innerJoin(participants, eq(participants.id, drawResults.participantId))
    .where(and(...conds))
    .orderBy(desc(drawResults.createdAt), asc(drawResults.rank));
}

export async function myResults(participantId: string) {
  const db = await getDb();
  return db
    .select({
      id: drawResults.id,
      status: drawResults.status,
      claimedAt: drawResults.claimedAt,
      createdAt: drawResults.createdAt,
      prizeName: prizes.name,
      prizeEmoji: prizes.emoji,
    })
    .from(drawResults)
    .innerJoin(prizes, eq(prizes.id, drawResults.prizeId))
    .where(and(eq(drawResults.participantId, participantId), ne(drawResults.status, "revoked")))
    .orderBy(desc(drawResults.createdAt));
}

export async function myWinCount(participantId: string) {
  const db = await getDb();
  const r = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(drawResults)
    .where(and(eq(drawResults.participantId, participantId), eq(drawResults.status, "won")));
  return Number(r[0]?.n ?? 0);
}

export async function drawsForEvent(eventId: string) {
  const db = await getDb();
  return db.select().from(draws).where(eq(draws.eventId, eventId)).orderBy(desc(draws.createdAt));
}
