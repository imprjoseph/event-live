"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { events } from "@/db/schema";
import { audit } from "@/lib/audit";
import { requireEventRole } from "@/lib/auth";
import { clientIp } from "@/lib/http";
import { newOnsiteCode } from "@/lib/onsite-code";
import { invalidateEventCache } from "@/server/events";

async function save(eventId: string, patch: Partial<typeof events.$inferInsert>, action: string, detail: Record<string, unknown>) {
  const { admin } = await requireEventRole(eventId, "host");
  const db = await getDb();
  const [row] = await db
    .update(events)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(events.id, eventId))
    .returning({ code: events.code });
  invalidateEventCache(row?.code);
  await audit(eventId, { type: "admin", id: admin.id, name: admin.name }, action, detail, await clientIp());
  revalidatePath(`/admin/events/${eventId}/onsite`);
}

/** 重新產生報到碼：舊碼（含動態碼）立即失效 */
export async function regenerateOnsiteCodeAction(eventId: string) {
  await save(eventId, { onsiteCode: newOnsiteCode() }, "onsite.regenerate_code", {});
}

/** 切換固定碼／每分鐘更換的動態碼 */
export async function setOnsiteRotatingAction(eventId: string, form: FormData) {
  const rotating = form.get("rotating") === "on";
  await save(eventId, { onsiteRotating: rotating }, "onsite.set_mode", { rotating });
}
