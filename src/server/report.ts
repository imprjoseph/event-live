import "server-only";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { participants, pollVotes, polls, quizAnswers, stamps } from "@/db/schema";
import { boothSummary, effectiveGoal, listBooths } from "./booths";
import { listPrizes } from "./draw";
import type { EventRow } from "./events";
import { onsiteStats } from "./onsite";
import { getTally, listPolls } from "./polls";
import { getBoard, listQuestions, questionStats } from "./quiz";
import { regStats } from "./registrations";

type Rows<T> = T[] | { rows: T[] };
const rowsOf = <T>(r: Rows<T>): T[] => (Array.isArray(r) ? r : r.rows);

export type TimelineBucket = { at: number; n: number };

/** 依資料跨度挑選時間區間（最多約 36 根長條），回傳區間分鐘數與每區間人數（沒有人的區間補 0） */
export function bucketize(perMinute: { m: number; n: number }[], maxBars = 36): { minutes: number; buckets: TimelineBucket[] } {
  if (!perMinute.length) return { minutes: 10, buckets: [] };
  const first = perMinute[0].m;
  const last = perMinute[perMinute.length - 1].m;
  const span = last - first + 1;
  const minutes = [5, 10, 15, 30, 60, 120, 240, 720, 1440].find((s) => Math.ceil(span / s) + 1 <= maxBars) ?? 1440;
  const start = Math.floor(first / minutes) * minutes;
  const count = Math.floor((last - start) / minutes) + 1;
  const buckets = Array.from({ length: count }, (_, i) => ({ at: (start + i * minutes) * 60_000, n: 0 }));
  for (const r of perMinute) buckets[Math.floor((r.m - start) / minutes)].n += r.n;
  return { minutes, buckets };
}

/** 活動成果報表：只有彙總數字與暱稱，不含電話、Email 等簽到欄位 */
export async function eventReport(event: EventRow) {
  const db = await getDb();
  const id = event.id;

  const [people, reg, perMinute, engagedRows] = await Promise.all([
    onsiteStats(id),
    event.modules.reg ? regStats(id) : null,
    db
      .select({ m: sql<number>`floor(extract(epoch from ${participants.checkedInAt}) / 60)::bigint`, n: sql<number>`count(*)::int` })
      .from(participants)
      .where(eq(participants.eventId, id))
      .groupBy(sql`1`)
      .orderBy(sql`1`),
    db.execute<{ n: number }>(sql`
      select count(*)::int as n from (
        select ${pollVotes.participantId} as pid from ${pollVotes} join ${polls} on ${polls.id} = ${pollVotes.pollId} where ${polls.eventId} = ${id}
        union select ${quizAnswers.participantId} from ${quizAnswers} where ${quizAnswers.eventId} = ${id}
        union select ${stamps.participantId} from ${stamps} where ${stamps.eventId} = ${id}
      ) t`),
  ]);
  const timeline = bucketize(perMinute.map((r) => ({ m: Number(r.m), n: Number(r.n) })));
  const peak = timeline.buckets.reduce<TimelineBucket | null>((a, b) => (!a || b.n > a.n ? b : a), null);
  const engaged = Number(rowsOf(engagedRows as Rows<{ n: number }>)[0]?.n ?? 0);

  const pollList = event.modules.poll ? (await listPolls(id)).filter((p) => p.status !== "draft") : [];
  const pollRows = await Promise.all(
    pollList.map(async (p) => {
      const t = await getTally(p);
      const top = p.kind === "rating" ? null : [...p.options].sort((a, b) => (t.counts[b.id] ?? 0) - (t.counts[a.id] ?? 0))[0];
      return {
        id: p.id,
        title: p.title,
        kind: p.kind,
        votes: t.total,
        avg: t.avg,
        top: top && (t.counts[top.id] ?? 0) > 0 ? { label: `${top.emoji ? `${top.emoji} ` : ""}${top.label}`, n: t.counts[top.id] ?? 0 } : null,
      };
    }),
  );

  let quiz = null;
  if (event.modules.quiz) {
    const qs = (await listQuestions(id)).filter((q) => q.status !== "draft");
    const [stats, board] = await Promise.all([questionStats(qs.map((q) => q.id)), getBoard(id)]);
    quiz = {
      questions: qs.map((q) => {
        const s = stats.get(q.id) ?? { total: 0, correct: 0 };
        return { id: q.id, prompt: q.prompt, answers: s.total, correct: s.correct, revealed: q.status === "revealed" };
      }),
      players: board.rows.length,
      revealed: board.revealed,
      top: board.rows.slice(0, 3).map((r) => ({ id: r.id, rank: r.rank, name: r.name, avatar: r.avatar, score: r.score })),
    };
  }

  let booths = null;
  if (event.boothsEnabled) {
    const list = await listBooths(id);
    if (list.length) booths = await boothSummary(id, effectiveGoal(event.stampGoal, list.length));
  }

  const prizes = event.modules.draw ? await listPrizes(id) : [];
  const draw = prizes.length
    ? {
        prizes: prizes.map((p) => ({ id: p.id, name: p.name, emoji: p.emoji, quantity: p.quantity, won: p.won, claimed: p.claimed, revoked: p.revoked })),
        quantity: prizes.reduce((a, p) => a + p.quantity, 0),
        won: prizes.reduce((a, p) => a + p.won, 0),
        claimed: prizes.reduce((a, p) => a + p.claimed, 0),
      }
    : null;

  return { people, reg, timeline, peak, engaged, polls: pollRows, quiz, booths, draw, generatedAt: new Date() };
}

export type EventReport = Awaited<ReturnType<typeof eventReport>>;
