import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { events, participants, rateLimits } from "@/db/schema";
import { ONSITE_WINDOW_SEC, checkOnsiteCode, currentOnsiteCode, newOnsiteCode, rotatingCode } from "@/lib/onsite-code";
import { assertUnderLimit, rateLimit } from "@/lib/ratelimit";
import { SELF_CHECKIN, onsiteStats, selfVerify } from "@/server/onsite";

const W = ONSITE_WINDOW_SEC * 1000;
const fixed = { id: "e1", onsiteCode: "0427", onsiteRotating: false };
const rotating = { id: "e1", onsiteCode: "0427", onsiteRotating: true };

describe("報到碼", () => {
  it("新碼是 4 位數字", () => {
    for (let i = 0; i < 50; i++) expect(newOnsiteCode()).toMatch(/^\d{4}$/);
  });

  it("固定碼：只接受正確的 4 位數", () => {
    expect(currentOnsiteCode(fixed)).toEqual({ code: "0427", expiresAt: null });
    expect(checkOnsiteCode(fixed, "0427")).toBe(true);
    expect(checkOnsiteCode(fixed, "0428")).toBe(false);
    expect(checkOnsiteCode(fixed, "427")).toBe(false);
    expect(checkOnsiteCode({ ...fixed, onsiteCode: null }, "0427")).toBe(false);
  });

  it("動態碼：每個時間窗不同，接受目前與上一個時間窗，更早的失效", () => {
    const t = 1_800_000_000_000;
    const cur = currentOnsiteCode(rotating, t)!;
    expect(cur.code).toMatch(/^\d{4}$/);
    expect(cur.expiresAt).toBeGreaterThan(t);
    expect(cur.expiresAt! - t).toBeLessThanOrEqual(W);
    expect(checkOnsiteCode(rotating, cur.code, t)).toBe(true);
    expect(checkOnsiteCode(rotating, cur.code, t + W)).toBe(true); // 剛換碼時的寬限
    const codes = new Set(Array.from({ length: 6 }, (_, i) => currentOnsiteCode(rotating, t + i * W)!.code));
    expect(codes.size).toBeGreaterThan(3);
    // 兩個時間窗之後，舊碼除非巧合相同，否則失效
    const later = t + 2 * W;
    const w = Math.floor(later / W);
    const stillValid = [w, w - 1].some((x) => rotatingCode("e1", "0427", x) === cur.code);
    expect(checkOnsiteCode(rotating, cur.code, later)).toBe(stillValid);
  });

  it("換掉種子碼或換活動，動態碼就不同", () => {
    const t = 1_800_000_000_000;
    const a = currentOnsiteCode(rotating, t)!.code;
    const others = [
      currentOnsiteCode({ ...rotating, onsiteCode: "9999" }, t)!.code,
      currentOnsiteCode({ ...rotating, id: "e2" }, t)!.code,
      currentOnsiteCode({ ...rotating, onsiteCode: "1111" }, t)!.code,
    ];
    expect(others.filter((c) => c === a).length).toBeLessThan(3);
  });
});

describe("自助報到與限流", () => {
  let eventId: string;
  let pid: string;
  beforeAll(async () => {
    const db = await getDb();
    eventId = (
      await db
        .insert(events)
        .values({ code: "t-onsite", name: "研討會", mode: "forum", checkinFields: [], screenToken: "x", onsiteCode: "1234", modules: { poll: false, quiz: false, draw: false, desk: false, onsite: true } })
        .returning({ id: events.id })
    )[0].id;
    const rows = await db
      .insert(participants)
      .values([0, 1, 2].map((i) => ({ eventId, identityHash: `o${i}`, displayName: `O${i}`, avatar: "🐶" })))
      .returning({ id: participants.id });
    pid = rows[0].id;
  });

  it("第一次報到寫入時間，重複報到不覆蓋", async () => {
    const a = await selfVerify(eventId, pid);
    expect(a?.isNew).toBe(true);
    const b = await selfVerify(eventId, pid);
    expect(b?.isNew).toBe(false);
    expect(b?.verifiedAt.getTime()).toBe(a?.verifiedAt.getTime());
    const db = await getDb();
    const [row] = await db.select().from(participants).where(eq(participants.id, pid));
    expect(row.verifiedBy).toBe(SELF_CHECKIN);
  });

  it("同時送出多次只算一次", async () => {
    const db = await getDb();
    const [{ id }] = await db.select({ id: participants.id }).from(participants).where(eq(participants.identityHash, "o1"));
    const out = await Promise.all(Array.from({ length: 5 }, () => selfVerify(eventId, id)));
    expect(out.filter((r) => r?.isNew)).toHaveLength(1);
  });

  it("其他活動的參與者無法報到", async () => {
    expect(await selfVerify("00000000-0000-0000-0000-000000000000", pid)).toBeNull();
  });

  it("統計：已簽到、已報到、未到場", async () => {
    const db = await getDb();
    const [{ id }] = await db.select({ id: participants.id }).from(participants).where(eq(participants.identityHash, "o2"));
    await db.update(participants).set({ verifiedAt: new Date(), verifiedBy: "小王" }).where(eq(participants.id, id));
    expect(await onsiteStats(eventId)).toEqual({ registered: 3, verified: 3, self: 2, staff: 1, absent: 0 });
  });

  it("猜錯達上限後，即使猜對也會被擋下", async () => {
    const key = "test:guess";
    const db = await getDb();
    await db.delete(rateLimits).where(eq(rateLimits.key, key));
    for (let i = 0; i < 3; i++) {
      await assertUnderLimit(key, 3, 600);
      await rateLimit(key, 3, 600).catch(() => {});
    }
    await expect(assertUnderLimit(key, 3, 600)).rejects.toThrow();
    await expect(assertUnderLimit("test:other", 3, 600)).resolves.toBeUndefined();
  });
});
