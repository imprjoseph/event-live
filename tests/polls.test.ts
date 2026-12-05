import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { events, participants, pollOptions, pollVotes, polls } from "@/db/schema";
import { optionLines, parseOptionLine } from "@/lib/poll-options";
import { getEventById, type EventRow } from "@/server/events";
import {
  castVote,
  getPoll,
  getTally,
  invalidateTally,
  phonePolls,
  pollStatus,
  resultsVisibleOnScreen,
  resultsVisibleToVoter,
  validateVote,
  type PollWithOptions,
} from "@/server/polls";

describe("選項解析", () => {
  it("開頭的表情符號拆成圖示", () => {
    expect(parseOptionLine("🍕 披薩")).toEqual({ emoji: "🍕", label: "披薩" });
    expect(parseOptionLine("👩‍💻工程師")).toEqual({ emoji: "👩‍💻", label: "工程師" });
    expect(parseOptionLine("  A 方案 ")).toEqual({ emoji: null, label: "A 方案" });
    expect(parseOptionLine("2025 年")).toEqual({ emoji: null, label: "2025 年" });
    expect(optionLines([{ emoji: "🍕", label: "披薩" }, { emoji: null, label: "麵" }])).toBe("🍕 披薩\n麵");
  });
});

describe("狀態與結果公開規則", () => {
  const t = 1_800_000_000_000;
  it("倒數到期即視為截止", () => {
    expect(pollStatus({ status: "open", closesAt: new Date(t + 1000) }, t)).toBe("open");
    expect(pollStatus({ status: "open", closesAt: new Date(t) }, t)).toBe("closed");
    expect(pollStatus({ status: "open", closesAt: null }, t)).toBe("open");
    expect(pollStatus({ status: "draft", closesAt: null }, t)).toBe("draft");
  });

  it("即時公布：投過票或截止後才看得到；截止後公布；不公布", () => {
    expect(resultsVisibleToVoter({ resultMode: "live" }, "open", false)).toBe(false);
    expect(resultsVisibleToVoter({ resultMode: "live" }, "open", true)).toBe(true);
    expect(resultsVisibleToVoter({ resultMode: "after_close" }, "open", true)).toBe(false);
    expect(resultsVisibleToVoter({ resultMode: "after_close" }, "closed", false)).toBe(true);
    expect(resultsVisibleToVoter({ resultMode: "hidden" }, "closed", true)).toBe(false);
    expect(resultsVisibleOnScreen({ resultMode: "live" }, "open")).toBe(true);
    expect(resultsVisibleOnScreen({ resultMode: "after_close" }, "open")).toBe(false);
    expect(resultsVisibleOnScreen({ resultMode: "hidden" }, "closed")).toBe(false);
  });
});

describe("投票流程", () => {
  let event: EventRow;
  let pids: string[];
  const db = () => getDb();

  async function makePoll(values: Partial<typeof polls.$inferInsert> & { labels?: string[] }): Promise<PollWithOptions> {
    const d = await db();
    const { labels = ["A", "B", "C"], ...rest } = values;
    const [p] = await d
      .insert(polls)
      .values({ eventId: event.id, title: "測試", status: "open", ...rest })
      .returning();
    if (rest.kind !== "rating") await d.insert(pollOptions).values(labels.map((label, sort) => ({ pollId: p.id, label, sort })));
    return (await getPoll(event.id, p.id))!;
  }

  beforeAll(async () => {
    const d = await db();
    const [e] = await d
      .insert(events)
      .values({ code: "t-poll", name: "投票測試", mode: "forum", checkinFields: [], screenToken: "x", modules: { poll: true, quiz: false, draw: false, desk: false } })
      .returning();
    event = (await getEventById(e.id))!;
    const rows = await d
      .insert(participants)
      .values(Array.from({ length: 6 }, (_, i) => ({ eventId: event.id, identityHash: `pv${i}`, displayName: `P${i}`, avatar: "🐶" })))
      .returning({ id: participants.id });
    pids = rows.map((r) => r.id);
  });

  it("檢查選票：單選一個、複選上限、評分範圍、陌生選項", async () => {
    const single = await makePoll({ kind: "single" });
    const [a, b] = single.options.map((o) => o.id);
    expect(validateVote(single, { optionIds: [a] }).optionIds).toEqual([a]);
    expect(() => validateVote(single, { optionIds: [a, b] })).toThrow("只能選一個");
    expect(() => validateVote(single, { optionIds: [] })).toThrow();
    expect(() => validateVote(single, { optionIds: ["00000000-0000-4000-8000-000000000000"] })).toThrow("重新整理");
    const multi = await makePoll({ kind: "multi", maxChoices: 2 });
    const ids = multi.options.map((o) => o.id);
    expect(validateVote(multi, { optionIds: [ids[2], ids[0], ids[0]] }).optionIds).toEqual([ids[0], ids[2]]); // 去重、依選項順序
    expect(() => validateVote(multi, { optionIds: ids })).toThrow("最多選 2 個");
    const rating = await makePoll({ kind: "rating" });
    expect(validateVote(rating, { rating: 5 }).rating).toBe(5);
    expect(() => validateVote(rating, { rating: 6 })).toThrow();
    expect(() => validateVote(rating, { rating: 0 })).toThrow();
  });

  it("一人一票：不可改票時重送回傳原本的票，同時連點也只算一票", async () => {
    const p = await makePoll({ kind: "single", allowChange: false });
    const [a, b] = p.options.map((o) => o.id);
    const first = await castVote(event, p, pids[0], { optionIds: [a] });
    expect(first.status).toBe("created");
    const again = await castVote(event, p, pids[0], { optionIds: [b] });
    expect(again.status).toBe("already");
    expect(again.vote.optionIds).toEqual([a]);
    const burst = await Promise.all(Array.from({ length: 5 }, () => castVote(event, p, pids[1], { optionIds: [b] })));
    expect(burst.filter((r) => r.status === "created")).toHaveLength(1);
    const d = await db();
    expect(await d.select().from(pollVotes).where(eq(pollVotes.pollId, p.id))).toHaveLength(2);
  });

  it("可改票時覆蓋原選擇", async () => {
    const p = await makePoll({ kind: "single", allowChange: true });
    const [a, b] = p.options.map((o) => o.id);
    await castVote(event, p, pids[0], { optionIds: [a] });
    const r = await castVote(event, p, pids[0], { optionIds: [b] });
    expect(r.status).toBe("changed");
    invalidateTally(p.id);
    const t = await getTally(p);
    expect(t.total).toBe(1);
    expect(t.counts).toEqual({ [b]: 1 });
  });

  it("尚未開始、已截止、倒數到期都不能投", async () => {
    const draft = await makePoll({ kind: "single", status: "draft" });
    await expect(castVote(event, draft, pids[0], { optionIds: [draft.options[0].id] })).rejects.toThrow("尚未開始");
    const closed = await makePoll({ kind: "single", status: "closed" });
    await expect(castVote(event, closed, pids[0], { optionIds: [closed.options[0].id] })).rejects.toThrow("已截止");
    const expired = await makePoll({ kind: "single", closesAt: new Date(Date.now() - 1000) });
    await expect(castVote(event, expired, pids[0], { optionIds: [expired.options[0].id] })).rejects.toThrow("已截止");
  });

  it("計票：複選各選項加總、評分平均", async () => {
    const m = await makePoll({ kind: "multi", maxChoices: 3 });
    const [a, b, c] = m.options.map((o) => o.id);
    await castVote(event, m, pids[0], { optionIds: [a, b] });
    await castVote(event, m, pids[1], { optionIds: [a] });
    await castVote(event, m, pids[2], { optionIds: [a, b, c] });
    invalidateTally(m.id);
    expect(await getTally(m)).toMatchObject({ total: 3, counts: { [a]: 3, [b]: 2, [c]: 1 } });

    const r = await makePoll({ kind: "rating" });
    for (const [i, s] of [5, 4, 4, 2].entries()) await castVote(event, r, pids[i], { rating: s });
    invalidateTally(r.id);
    const t = await getTally(r);
    expect(t.total).toBe(4);
    expect(t.ratings).toEqual([0, 1, 0, 2, 1]);
    expect(t.avg).toBe(3.8);
  });

  it("手機看不到準備中的題目；結果依公開規則", async () => {
    const d = await db();
    await d.delete(polls).where(eq(polls.eventId, event.id));
    const hidden = await makePoll({ title: "不公布", kind: "single", resultMode: "hidden" });
    const live = await makePoll({ title: "即時", kind: "single", resultMode: "live" });
    await makePoll({ title: "草稿", kind: "single", status: "draft" });
    await castVote(event, hidden, pids[0], { optionIds: [hidden.options[0].id] });
    await castVote(event, live, pids[0], { optionIds: [live.options[1].id] });
    const mine = await phonePolls(event, pids[0]);
    expect(mine.polls.map((p) => p.title).sort()).toEqual(["不公布", "即時"]);
    expect(mine.polls.find((p) => p.title === "不公布")?.results).toBeNull();
    expect(mine.polls.find((p) => p.title === "即時")?.results?.total).toBe(1);
    expect(mine.polls.find((p) => p.title === "即時")?.myVote?.optionIds).toEqual([live.options[1].id]);
    // 沒投過票的人在即時公布模式下也還看不到結果
    const other = await phonePolls(event, pids[5]);
    expect(other.polls.find((p) => p.title === "即時")?.results).toBeNull();
  });
});
