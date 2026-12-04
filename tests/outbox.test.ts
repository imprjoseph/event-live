import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "@/db";
import { eventState, events } from "@/db/schema";
import { latestOutboxId, publish, readOutbox } from "@/lib/realtime";

describe("即時事件外送匣（多台伺服器）", () => {
  let eventId: string;
  beforeAll(async () => {
    process.env.REALTIME_OUTBOX = "1";
    const db = await getDb();
    eventId = (await db.insert(events).values({ code: "t-outbox", name: "外送匣", checkinFields: [], screenToken: "x" }).returning({ id: events.id }))[0].id;
    await db.insert(eventState).values({ eventId, scene: { type: "checkin" } });
  });
  afterAll(() => {
    delete process.env.REALTIME_OUTBOX;
  });

  it("依序讀到 publish 的訊息，可從游標續讀", async () => {
    const start = await latestOutboxId(eventId);
    await publish(eventId, "onsite.verified", { count: 1 });
    await publish(eventId, "scene.changed", { scene: { type: "idle" } }, { bumpVersion: true });
    await publish(eventId, "onsite.verified", { count: 2 });
    const rows = await readOutbox(eventId, start);
    expect(rows.map((r) => r.msg.type)).toEqual(["onsite.verified", "scene.changed", "onsite.verified"]);
    expect(rows[1].msg.v).toBeGreaterThan(1);
    const rest = await readOutbox(eventId, rows[0].id);
    expect(rest).toHaveLength(2);
    expect(await latestOutboxId(eventId)).toBe(rows[2].id);
  });

  it("不會讀到其他活動的訊息", async () => {
    expect(await readOutbox("00000000-0000-0000-0000-000000000000", 0)).toEqual([]);
  });
});
