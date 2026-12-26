import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { events, participants, roster } from "@/db/schema";
import { IDENTITY_MODES, buildCheckinFields, checkinOptionsOf, sameCheckinFields } from "@/lib/checkin-fields";
import { identityHash } from "@/lib/identity";
import { checkinFieldsUsage, fieldsLockedReason, updateEventSettings } from "@/server/checkin-fields";
import { getEventById, type EventRow } from "@/server/events";
import { insertParticipant } from "@/server/participants";
import { upsertRegistrations } from "@/server/registrations";

const none = { org: false, title: false, email: false };
const EMPLOYEE = buildCheckinFields({ mode: "name_employee", ...none });
const PHONE = buildCheckinFields({ mode: "name_phone", ...none });

describe("簽到欄位選項", () => {
  it("儲存的欄位可以還原成設定選項", () => {
    for (const mode of IDENTITY_MODES)
      for (const on of [true, false]) {
        const o = { mode, org: on, title: !on, email: mode !== "name_email" && on };
        expect(checkinOptionsOf(buildCheckinFields(o))).toEqual(o);
      }
  });

  it("只比較收的資料，不比較範例文字與順序", () => {
    expect(sameCheckinFields(PHONE, PHONE.map((f) => ({ ...f, placeholder: "x" })).reverse())).toBe(true);
    expect(sameCheckinFields(PHONE, EMPLOYEE)).toBe(false);
    expect(sameCheckinFields(PHONE, buildCheckinFields({ mode: "name_phone", ...none, org: true }))).toBe(false);
  });
});

describe("修改簽到欄位", () => {
  let event: EventRow;
  let n = 0;
  const reload = async () => (await getEventById(event.id))!;
  const person = (fields: typeof PHONE, values: Record<string, string>) => ({
    eventId: event.id,
    identityHash: identityHash(event.id, fields, values),
    displayName: values.name,
    avatar: "🐶",
    fields: values,
  });

  beforeEach(async () => {
    const db = await getDb();
    const [e] = await db.insert(events).values({ code: `t-fields-${++n}`, name: "欄位測試", checkinFields: EMPLOYEE, screenToken: "x" }).returning();
    event = e;
  });

  it("沒有人簽到也沒有名單時可以修改，活動代碼不變", async () => {
    const r = await updateEventSettings(event.id, { name: "新名稱" }, PHONE);
    expect(r.changed).toContain("checkinFields");
    expect(await reload()).toMatchObject({ code: event.code, name: "新名稱", checkinFields: PHONE });
  });

  it("有人簽到後不能修改，其他設定也不會只存一半", async () => {
    await insertParticipant(person(EMPLOYEE, { name: "王小明", employeeId: "A1" }), EMPLOYEE);
    await expect(updateEventSettings(event.id, { name: "新名稱" }, PHONE)).rejects.toMatchObject({ status: 409, code: "checkin_fields_locked" });
    expect(await reload()).toMatchObject({ name: "欄位測試", checkinFields: EMPLOYEE });
  });

  it("欄位沒變或沒送出時，有人簽到仍可改其他設定", async () => {
    await insertParticipant(person(EMPLOYEE, { name: "王小明", employeeId: "A1" }), EMPLOYEE);
    expect((await updateEventSettings(event.id, { name: "甲" }, EMPLOYEE)).changed).toEqual(["name"]);
    expect((await updateEventSettings(event.id, { name: "乙" })).changed).toEqual(["name"]);
    expect((await reload()).name).toBe("乙");
  });

  it("匯入報名資料或舊版名單後不能修改", async () => {
    await upsertRegistrations(event, [{ row: 2, values: { name: "李小華", employeeId: "B2" } }], "csv");
    await expect(updateEventSettings(event.id, {}, PHONE)).rejects.toMatchObject({ code: "checkin_fields_locked" });
    expect(fieldsLockedReason(await checkinFieldsUsage(event.id))).toBe("已有 1 筆報名資料");

    const db = await getDb();
    const [e2] = await db.insert(events).values({ code: `t-fields-r${n}`, name: "名單", checkinFields: EMPLOYEE, screenToken: "x" }).returning();
    await db.insert(roster).values({ eventId: e2.id, identityHash: "h", displayName: "名單上的人" });
    await expect(updateEventSettings(e2.id, {}, PHONE)).rejects.toMatchObject({ code: "checkin_fields_locked" });
  });

  it("用舊欄位送出的簽到與匯入會被擋下，不會存入", async () => {
    await updateEventSettings(event.id, { name: "x" }, PHONE);
    await expect(insertParticipant(person(EMPLOYEE, { name: "王小明", employeeId: "A1" }), EMPLOYEE)).rejects.toMatchObject({ code: "checkin_fields_changed" });
    // event 是修改前讀到的舊資料
    await expect(upsertRegistrations(event, [{ row: 2, values: { name: "李小華", employeeId: "B2" } }], "sheet")).rejects.toMatchObject({ code: "checkin_fields_changed" });
    expect(await checkinFieldsUsage(event.id)).toEqual({ participants: 0, registrations: 0 });
    expect(await insertParticipant(person(PHONE, { name: "王小明", phone: "0912345678" }), PHONE)).toMatchObject({ seq: 1 });
  });

  it("簽到與修改同時發生時只有一個成功", async () => {
    const [a, b] = await Promise.allSettled([
      insertParticipant(person(EMPLOYEE, { name: "王小明", employeeId: "A1" }), EMPLOYEE),
      updateEventSettings(event.id, { name: "x" }, PHONE),
    ]);
    expect([a.status, b.status].sort()).toEqual(["fulfilled", "rejected"]);
    const db = await getDb();
    const ps = await db.select().from(participants).where(eq(participants.eventId, event.id));
    expect(ps).toHaveLength(a.status === "fulfilled" ? 1 : 0);
  });
});
