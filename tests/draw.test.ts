import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { booths, drawResults, draws, events, participants, prizes, stamps } from "@/db/schema";
import { sha256 } from "@/lib/crypto";
import {
  claimResult,
  eligibleIds,
  parsePassCode,
  passCode,
  pickRandom,
  promoteBackup,
  revokeResult,
  runDraw,
  type PrizeRow,
} from "@/server/draw";
import type { EventRow } from "@/server/events";

let event: EventRow;
let people: string[] = [];
const op = { id: "00000000-0000-0000-0000-000000000000", name: "測試主持人" };

async function prize(values: Partial<typeof prizes.$inferInsert>): Promise<PrizeRow> {
  const db = await getDb();
  return (await db.insert(prizes).values({ eventId: event.id, name: "獎", quantity: 1, ...values }).returning())[0];
}
const draw = (p: PrizeRow, count: number, backups = 0) => runDraw({ event, prize: p, count, backups, operator: { ...op, id: undefined as unknown as string } });

beforeAll(async () => {
  const db = await getDb();
  event = (
    await db
      .insert(events)
      .values({ code: "t-draw", name: "測試", checkinFields: [], screenToken: "x", boothsEnabled: true, stampGoal: 2, modules: { poll: false, quiz: false, draw: true, desk: true } })
      .returning()
  )[0];
  const rows = await db
    .insert(participants)
    .values(Array.from({ length: 30 }, (_, i) => ({ eventId: event.id, identityHash: `h${i}`, displayName: `P${i}`, avatar: "🐶", verifiedAt: i < 3 ? new Date() : null })))
    .returning({ id: participants.id });
  people = rows.map((r) => r.id);
  // 2 個攤位，前 4 人集滿 2 章、第 5 人只有 1 章
  const bs = await db.insert(booths).values([0, 1].map((i) => ({ eventId: event.id, name: `B${i}`, publicCode: `tb${i}xxxxx`, verifyCode: "0000" }))).returning({ id: booths.id });
  await db.insert(stamps).values([
    ...people.slice(0, 4).flatMap((pid) => bs.map((b) => ({ eventId: event.id, boothId: b.id, participantId: pid, method: "self" as const }))),
    { eventId: event.id, boothId: bs[0].id, participantId: people[4], method: "self" as const },
  ]);
});

describe("pickRandom", () => {
  it("不重複、數量正確、不超過母體", () => {
    const out = pickRandom([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 4);
    expect(out).toHaveLength(4);
    expect(new Set(out).size).toBe(4);
    expect(pickRandom([1, 2], 5)).toHaveLength(2);
  });
  it("每個人被抽中的機會大致相同", () => {
    const hits = new Array(5).fill(0);
    for (let i = 0; i < 5000; i++) hits[pickRandom([0, 1, 2, 3, 4], 1)[0]]++;
    for (const h of hits) expect(h).toBeGreaterThan(850);
  });
});

describe("runDraw", () => {
  it("抽出不重複的得主，並記錄資格人數與名單雜湊", async () => {
    const p = await prize({ quantity: 3 });
    const pool = await eligibleIds(await getDb(), event, p);
    const out = await draw(p, 3);
    expect(out.winners).toHaveLength(3);
    expect(new Set(out.winners).size).toBe(3);
    expect(out.poolSize).toBe(pool.length);
    expect(out.poolHash).toBe(sha256(pool.join(",")));
    const db = await getDb();
    const d = (await db.select().from(draws).where(eq(draws.id, out.drawId)))[0];
    expect(d.operatorName).toBe("測試主持人");
    expect(d.winnerCount).toBe(3);
  });

  it("不會超過名額；抽完後再抽會被拒絕", async () => {
    const p = await prize({ quantity: 3 });
    expect((await draw(p, 2)).winners).toHaveLength(2);
    expect((await draw(p, 5)).winners).toHaveLength(1);
    await expect(draw(p, 1)).rejects.toThrow("全部抽完");
  });

  it("同時按下多次也不會超抽", async () => {
    const p = await prize({ quantity: 3 });
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => draw(p, 1)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    const db = await getDb();
    const won = await db.select().from(drawResults).where(and(eq(drawResults.prizeId, p.id), eq(drawResults.status, "won")));
    expect(won).toHaveLength(3);
  });

  it("已中過其他獎的人不會再中（除非允許重複中獎）", async () => {
    const db = await getDb();
    const winners = new Set(
      (await db.select({ id: drawResults.participantId }).from(drawResults).where(eq(drawResults.status, "won"))).map((r) => r.id),
    );
    const strict = await prize({ quantity: 1 });
    const pool = await eligibleIds(db, event, strict);
    expect(pool.some((id) => winners.has(id))).toBe(false);
    const loose = await prize({ quantity: 1, allowRepeatWinner: true });
    expect((await eligibleIds(db, event, loose)).length).toBe(30);
  });

  it("資格限定：現場報到者、集章達標者", async () => {
    const db = await getDb();
    const v = await prize({ pool: "verified", allowRepeatWinner: true });
    expect((await eligibleIds(db, event, v)).sort()).toEqual(people.slice(0, 3).sort());
    const s = await prize({ pool: "stamps", allowRepeatWinner: true });
    expect((await eligibleIds(db, event, s)).sort()).toEqual(people.slice(0, 4).sort());
  });

  it("沒有資格者時回報錯誤", async () => {
    const v = await prize({ pool: "verified", quantity: 5 });
    const db = await getDb();
    const pool = await eligibleIds(db, event, v);
    if (pool.length) await draw(v, pool.length);
    await expect(draw(v, 1)).rejects.toThrow("沒有符合資格");
  });
});

describe("取消、遞補、領獎", () => {
  it("取消得主後由備取遞補，被取消者不會再被同一獎項抽中", async () => {
    const p = await prize({ quantity: 1, allowRepeatWinner: true });
    const out = await draw(p, 1, 2);
    const db = await getDb();
    const rows = await db.select().from(drawResults).where(eq(drawResults.drawId, out.drawId));
    const winner = rows.find((r) => r.status === "won")!;
    await revokeResult(event.id, winner.id, "主持人", "不在現場");
    await expect(revokeResult(event.id, winner.id, "主持人", "重複")).rejects.toThrow();
    const promoted = await promoteBackup(event, p);
    expect(promoted.participantId).toBe(out.backups[0]);
    await expect(promoteBackup(event, p)).rejects.toThrow("名額已滿");
    expect(await eligibleIds(db, event, p)).not.toContain(winner.participantId);
  });

  it("同一獎品不能重複領取，備取不能領", async () => {
    const p = await prize({ quantity: 1, allowRepeatWinner: true });
    const out = await draw(p, 1, 1);
    const db = await getDb();
    const rows = await db.select().from(drawResults).where(eq(drawResults.drawId, out.drawId));
    const won = rows.find((r) => r.status === "won")!;
    const backup = rows.find((r) => r.status === "backup")!;
    const tries = await Promise.all([claimResult(event.id, won.id, "A"), claimResult(event.id, won.id, "B")]);
    expect(tries.filter(Boolean)).toHaveLength(1);
    expect(await claimResult(event.id, backup.id, "A")).toBe(false);
    await expect(revokeResult(event.id, won.id, "主持人", "x")).rejects.toThrow("已領獎");
  });
});

describe("通行 QR", () => {
  it("可解析，竄改後失效，且不含個資", () => {
    const id = people[0];
    const code = passCode(id);
    expect(parsePassCode(code)).toBe(id);
    expect(parsePassCode(code.replace(/.$/, (c) => (c === "a" ? "b" : "a")))).toBeNull();
    expect(parsePassCode(`HL1.${people[1]}.${code.split(".")[2]}`)).toBeNull();
    expect(code).not.toMatch(/P0|測試/);
  });
});
