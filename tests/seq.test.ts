import { beforeAll, describe, expect, it } from "vitest";
import { getDb } from "@/db";
import { events } from "@/db/schema";
import { fmtSeq, parseSeqQuery } from "@/lib/seq";
import { insertParticipant } from "@/server/participants";

describe("報到序號格式", () => {
  it("顯示與搜尋", () => {
    expect(fmtSeq(7)).toBe("No.007");
    expect(fmtSeq(1024)).toBe("No.1024");
    expect(fmtSeq(null)).toBe("");
    expect(parseSeqQuery("No.023")).toBe(23);
    expect(parseSeqQuery("#5")).toBe(5);
    expect(parseSeqQuery("12")).toBe(12);
    expect(parseSeqQuery("王小明")).toBeNull();
  });
});

describe("配發報到序號", () => {
  let eventId: string;
  let otherId: string;
  beforeAll(async () => {
    const db = await getDb();
    const rows = await db
      .insert(events)
      .values([
        { code: "t-seq", name: "序號", checkinFields: [], screenToken: "x" },
        { code: "t-seq2", name: "序號2", checkinFields: [], screenToken: "y" },
      ])
      .returning({ id: events.id });
    [eventId, otherId] = rows.map((r) => r.id);
  });
  const make = (ev: string, i: number) => insertParticipant({ eventId: ev, identityHash: `s${i}`, displayName: `S${i}`, avatar: "🐶" });

  it("同時湧入也連號、不重號", async () => {
    const out = await Promise.all(Array.from({ length: 20 }, (_, i) => make(eventId, i)));
    expect(out.map((p) => p!.seq).sort((a, b) => a! - b!)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it("重複簽到不消耗序號", async () => {
    expect(await make(eventId, 3)).toBeNull();
    expect((await make(eventId, 99))!.seq).toBe(21);
  });

  it("每場活動各自從 1 開始", async () => {
    expect((await make(otherId, 1))!.seq).toBe(1);
  });
});
