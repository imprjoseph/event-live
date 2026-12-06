"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { events } from "@/db/schema";
import { audit } from "@/lib/audit";
import { requireEventRole } from "@/lib/auth";
import { ApiError, clientIp, err } from "@/lib/http";
import { rateLimit } from "@/lib/ratelimit";
import { RETENTION_CHOICES } from "@/lib/retention";
import { getEventById, invalidateEventCache } from "@/server/events";
import { anonymizeEvent } from "@/server/retention";
import type { FormState } from "./actions";

function fail(e: unknown): FormState {
  if (e instanceof ApiError) return { error: e.message };
  if (e instanceof z.ZodError) return { error: e.issues[0]?.message ?? "輸入格式錯誤" };
  console.error(e);
  return { error: "系統忙碌中，請稍後再試" };
}

const paths = (id: string) => {
  revalidatePath(`/admin/events/${id}/privacy`);
  revalidatePath(`/admin/events/${id}`);
};

/** 調整保留天數（只有擁有者） */
export async function setRetentionAction(eventId: string, _: FormState, form: FormData): Promise<FormState> {
  try {
    const { admin } = await requireEventRole(eventId, "owner");
    const days = z.coerce
      .number()
      .refine((n) => (RETENTION_CHOICES as readonly number[]).includes(n), "請選擇保留天數")
      .parse(form.get("days"));
    const event = await getEventById(eventId);
    if (!event) throw err.notFound();
    if (event.anonymizedAt) throw err.conflict("個資已清除，無法再調整");
    const db = await getDb();
    await db.update(events).set({ retentionDays: days, updatedAt: new Date() }).where(eq(events.id, eventId));
    invalidateEventCache(event.code);
    await audit(eventId, { type: "admin", id: admin.id, name: admin.name }, "event.retention", { from: event.retentionDays, to: days }, await clientIp());
    paths(eventId);
    return { ok: `已改為活動結束後 ${days} 天清除` };
  } catch (e) {
    return fail(e);
  }
}

/** 立即清除個資（只有擁有者；需輸入活動網址代碼確認） */
export async function anonymizeNowAction(eventId: string, _: FormState, form: FormData): Promise<FormState> {
  try {
    const { admin } = await requireEventRole(eventId, "owner");
    await rateLimit(`anonymize:${admin.id}`, 5, 3600);
    const event = await getEventById(eventId);
    if (!event) throw err.notFound();
    const typed = String(form.get("confirm") ?? "").trim().toLowerCase();
    if (typed !== event.code.toLowerCase()) return { error: `請輸入活動網址代碼「${event.code}」確認` };
    const r = await anonymizeEvent(eventId, { type: "admin", id: admin.id, name: admin.name }, { auto: false, ip: await clientIp() });
    if (!r) return { error: "這場活動的個資已經清除過了" };
    paths(eventId);
    return { ok: `已清除：${r.participants} 位參與者、${r.registrations} 筆報名資料` };
  } catch (e) {
    return fail(e);
  }
}
