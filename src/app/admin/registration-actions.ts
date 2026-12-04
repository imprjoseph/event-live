"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { events, registrations } from "@/db/schema";
import { audit } from "@/lib/audit";
import { requireEventRole } from "@/lib/auth";
import { parseCsv } from "@/lib/csv";
import { ApiError, clientIp } from "@/lib/http";
import { MailError } from "@/lib/mailer";
import { mapRegistrationRows } from "@/lib/registration-import";
import { getEventById, invalidateEventCache } from "@/server/events";
import { newRegToken, upsertRegistrations } from "@/server/registrations";
import { resetReminder, sendReminders, sendTestReminder } from "@/server/reminders";

export type RegState = { ok?: string; error?: string; details?: string[] } | undefined;

const actor = (a: { id: string; name: string }) => ({ type: "admin" as const, id: a.id, name: a.name });
const refresh = (id: string) => revalidatePath(`/admin/events/${id}/registrations`);

function fail(e: unknown): RegState {
  if (e instanceof ApiError || e instanceof MailError) return { error: e.message };
  if (e instanceof z.ZodError) return { error: e.issues[0]?.message ?? "輸入格式錯誤" };
  console.error(e);
  return { error: "系統忙碌中，請稍後再試" };
}

async function load(eventId: string) {
  const { admin } = await requireEventRole(eventId, "admin");
  const event = await getEventById(eventId);
  if (!event) throw new ApiError(404, "not_found", "找不到活動");
  return { admin, event };
}

/** 上傳 CSV 匯入報名資料（Excel 請另存為 CSV UTF-8） */
export async function importCsvAction(eventId: string, _: RegState, form: FormData): Promise<RegState> {
  try {
    const { admin, event } = await load(eventId);
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return { error: "請選擇 CSV 檔" };
    if (file.size > 900_000) return { error: "檔案太大（上限約 900KB，約 5,000 筆）" };
    const buf = new Uint8Array(await file.arrayBuffer());
    let text = new TextDecoder("utf-8").decode(buf);
    // Excel 存成「CSV（逗號分隔）」時常是 Big5
    if (text.includes("�")) text = new TextDecoder("big5").decode(buf);
    const rows = parseCsv(text);
    if (rows.length < 2) return { error: "檔案沒有資料" };
    const r = mapRegistrationRows(event.checkinFields, rows[0], rows.slice(1).slice(0, 5000));
    if (r.missing.length) return { error: `找不到欄位：${r.missing.join("、")}。請確認第一列是標題（例如「姓名」「手機」）` };
    const res = await upsertRegistrations(event, r.rows, "csv");
    await audit(event.id, actor(admin), "reg.import_csv", { ...res, errors: r.errors.length }, await clientIp());
    refresh(eventId);
    return {
      ok: `匯入完成：新增 ${res.inserted} 筆、更新 ${res.updated} 筆${r.errors.length ? `，${r.errors.length} 列未匯入` : ""}`,
      details: r.errors.slice(0, 20).map((e) => `第 ${e.row} 列：${e.reason}`),
    };
  } catch (e) {
    return fail(e);
  }
}

export async function regenerateRegTokenAction(eventId: string) {
  const { admin, event } = await load(eventId);
  const db = await getDb();
  await db.update(events).set({ regToken: newRegToken() }).where(eq(events.id, event.id));
  invalidateEventCache(event.code);
  await audit(event.id, actor(admin), "reg.regenerate_token", {}, await clientIp());
  refresh(eventId);
}

const settingsSchema = z.object({
  schedule: z.enum(["off", "d1", "d2"]),
  note: z.string().trim().max(500, "附加訊息最多 500 字").default(""),
  requireRoster: z.literal("on").optional(),
});

export async function saveReminderSettingsAction(eventId: string, _: RegState, form: FormData): Promise<RegState> {
  try {
    const { admin, event } = await load(eventId);
    const input = settingsSchema.parse(Object.fromEntries(form));
    if (input.schedule !== "off" && !event.startsAt) return { error: "請先在活動設定填寫開始時間，才能排程寄送" };
    const db = await getDb();
    await db
      .update(events)
      .set({ reminderSchedule: input.schedule, reminderNote: input.note, requireRoster: input.requireRoster === "on", updatedAt: new Date() })
      .where(eq(events.id, event.id));
    invalidateEventCache(event.code);
    await audit(event.id, actor(admin), "reg.settings", { schedule: input.schedule, requireRoster: input.requireRoster === "on" }, await clientIp());
    refresh(eventId);
    return { ok: "已儲存" };
  } catch (e) {
    return fail(e);
  }
}

export async function sendTestAction(eventId: string, _: RegState, form: FormData): Promise<RegState> {
  try {
    const { admin, event } = await load(eventId);
    const to = z.email("請輸入正確的 Email").parse(String(form.get("to") ?? "").trim());
    const { via } = await sendTestReminder(event, to);
    await audit(event.id, actor(admin), "reg.test_mail", {}, await clientIp());
    return { ok: `測試信已寄出（寄件帳號 ${via.replace(/^(.{3}).*@/, "$1***@")}），請到收件匣查看，也請檢查垃圾郵件` };
  } catch (e) {
    return fail(e);
  }
}

export async function sendNowAction(eventId: string): Promise<RegState> {
  try {
    const { admin, event } = await load(eventId);
    const r = await sendReminders(event, { limit: 150, deadlineMs: 50_000 });
    await audit(event.id, actor(admin), "reg.send_reminders", { sent: r.sent, failed: r.failed, remaining: r.remaining }, await clientIp());
    refresh(eventId);
    if (r.stopped) return { error: `已寄出 ${r.sent} 封後暫停：${r.stopped}` };
    return {
      ok: `已寄出 ${r.sent} 封${r.failed ? `，${r.failed} 封失敗` : ""}${r.remaining ? `；還有 ${r.remaining} 封未寄，請再按一次繼續` : "，全部完成"}`,
    };
  } catch (e) {
    return fail(e);
  }
}

export async function resetReminderAction(eventId: string, registrationId: string) {
  const { admin, event } = await load(eventId);
  await resetReminder(event.id, registrationId);
  await audit(event.id, actor(admin), "reg.reset_reminder", { registrationId }, await clientIp());
  refresh(eventId);
}

/** 刪除報名資料（已簽到者不可刪，避免出席紀錄斷鏈） */
export async function deleteRegistrationAction(eventId: string, registrationId: string) {
  const { admin, event } = await load(eventId);
  const db = await getDb();
  await db
    .delete(registrations)
    .where(and(eq(registrations.eventId, event.id), eq(registrations.id, registrationId), isNull(registrations.participantId)));
  await audit(event.id, actor(admin), "reg.delete", { registrationId }, await clientIp());
  refresh(eventId);
}
