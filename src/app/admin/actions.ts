"use server";

import { newOnsiteCode } from "@/lib/onsite-code";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { adminUsers, eventMembers, eventState, events, type CheckinField, type Scene } from "@/db/schema";
import { audit } from "@/lib/audit";
import {
  createAdminSession,
  destroyAdminSession,
  hashPassword,
  requireAdmin,
  requireEventRole,
  verifyPassword,
} from "@/lib/auth";
import { DEFAULT_CHECKIN_FIELDS } from "@/lib/checkin-validate";
import { randomCode, randomToken } from "@/lib/crypto";
import { ApiError, clientIp } from "@/lib/http";
import { rateLimit } from "@/lib/ratelimit";
import { publish } from "@/lib/realtime";
import { invalidateEventCache } from "@/server/events";

export type FormState = { error?: string; ok?: string } | undefined;

function fail(e: unknown): FormState {
  if (e instanceof ApiError) return { error: e.message };
  if (e instanceof z.ZodError) return { error: e.issues[0]?.message ?? "輸入格式錯誤" };
  console.error(e);
  return { error: "系統忙碌中，請稍後再試" };
}

/* ------------------------------ 登入 ------------------------------ */

export async function loginAction(_: FormState, form: FormData): Promise<FormState> {
  try {
    const ip = await clientIp();
    await rateLimit(`login:${ip}`, 10, 300);
    const email = String(form.get("email") ?? "").trim().toLowerCase();
    const password = String(form.get("password") ?? "");
    const db = await getDb();
    const user = (await db.select().from(adminUsers).where(eq(adminUsers.email, email)).limit(1))[0];
    // 帳號不存在時也做一次 bcrypt，避免以回應時間猜測帳號
    const valid = await verifyPassword(password, user?.passwordHash ?? "$2b$11$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv");
    if (!user || !valid) {
      await audit(null, { type: "system" }, "admin.login_failed", { email }, ip);
      return { error: "帳號或密碼錯誤" };
    }
    if (user.disabledAt) {
      await audit(null, { type: "system" }, "admin.login_failed", { email, disabled: true }, ip);
      return { error: "此帳號已停用，請聯絡系統管理員" };
    }
    await createAdminSession(user.id);
    await audit(null, { type: "admin", id: user.id, name: user.name }, "admin.login", {}, ip);
  } catch (e) {
    return fail(e);
  }
  redirect("/admin");
}

export async function logoutAction() {
  await destroyAdminSession();
  redirect("/admin/login");
}

/* ------------------------------ 活動 ------------------------------ */

const eventSchema = z.object({
  name: z.string().trim().min(2, "活動名稱至少 2 個字").max(60),
  tagline: z.string().trim().max(80).default(""),
  code: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]{3,24}$/, "活動代碼限 3–24 個英數字或 -")
    .optional()
    .or(z.literal("")),
  mode: z.enum(["gala", "forum", "fair"]),
  venue: z.string().trim().max(80).default(""),
  startsAt: z.string().optional(),
  endsAt: z.string().optional(),
  themeColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "主題色格式錯誤").default("#ff5a7a"),
  logoUrl: z.string().trim().url("Logo 網址格式錯誤").optional().or(z.literal("")),
  accessPassword: z.string().max(64).optional(),
  clearPassword: z.string().optional(),
  stampGoal: z.coerce.number().int().min(1).max(50).default(3),
  mod_booths: z.literal("on").optional(),
  mod_poll: z.literal("on").optional(),
  mod_quiz: z.literal("on").optional(),
  mod_draw: z.literal("on").optional(),
  mod_desk: z.literal("on").optional(),
  mod_onsite: z.literal("on").optional(),
  mod_reg: z.literal("on").optional(),
  opt_org: z.literal("on").optional(),
  opt_title: z.literal("on").optional(),
  opt_email: z.literal("on").optional(),
  identityMode: z.enum(["name_employee", "name_phone", "name_email", "nickname"]).default("name_employee"),
  status: z.enum(["draft", "live", "ended"]).optional(),
});

function modulesOf(input: z.infer<typeof eventSchema>) {
  return {
    boothsEnabled: input.mod_booths === "on",
    modules: { poll: input.mod_poll === "on", quiz: input.mod_quiz === "on", draw: input.mod_draw === "on", desk: input.mod_desk === "on", onsite: input.mod_onsite === "on", reg: input.mod_reg === "on" },
  };
}

/** 簽到欄位：識別欄位（必填，用於防重複）＋勾選的選填欄位（單位、職稱、Email） */
function fieldsFor(input: z.infer<typeof eventSchema>): CheckinField[] {
  const base = identityFields(input.identityMode);
  const extra: CheckinField[] = [];
  if (input.opt_org === "on") extra.push({ key: "org", label: "服務單位", type: "text", required: false, identity: false, placeholder: "例如：好日子科技" });
  if (input.opt_title === "on") extra.push({ key: "title", label: "職稱", type: "text", required: false, identity: false, placeholder: "例如：專案經理" });
  if (input.opt_email === "on" && !base.some((f) => f.key === "email"))
    extra.push({ key: "email", label: "Email", type: "email", required: false, identity: false, placeholder: "you@example.com" });
  return [...base, ...extra];
}

function identityFields(mode: z.infer<typeof eventSchema>["identityMode"]): CheckinField[] {
  switch (mode) {
    case "name_phone":
      return [
        { key: "name", label: "姓名", type: "text" as const, required: true, identity: true, placeholder: "王小明" },
        { key: "phone", label: "手機號碼", type: "tel" as const, required: true, identity: true, placeholder: "0912345678" },
      ];
    case "name_email":
      return [
        { key: "name", label: "姓名", type: "text" as const, required: true, identity: false, placeholder: "王小明" },
        { key: "email", label: "Email", type: "email" as const, required: true, identity: true, placeholder: "you@example.com" },
      ];
    case "nickname":
      return [{ key: "nickname", label: "暱稱", type: "text" as const, required: true, identity: true, placeholder: "小明" }];
    default:
      return DEFAULT_CHECKIN_FIELDS;
  }
}

/** datetime-local 沒有時區，一律視為活動當地時間（預設 +08:00） */
function toDate(s?: string) {
  if (!s) return null;
  const withTz = /[zZ]|[+-]\d{2}:\d{2}$/.test(s) ? s : `${s}${process.env.EVENT_TZ_OFFSET ?? "+08:00"}`;
  const d = new Date(withTz);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function createEventAction(_: FormState, form: FormData): Promise<FormState> {
  let id: string;
  try {
    const admin = await requireAdmin();
    const input = eventSchema.parse(Object.fromEntries(form));
    const db = await getDb();
    const code = input.code || randomCode(6);
    const exists = await db.select({ id: events.id }).from(events).where(eq(events.code, code)).limit(1);
    if (exists[0]) return { error: "活動代碼已被使用，請換一個" };
    const row = (
      await db
        .insert(events)
        .values({
          code,
          name: input.name,
          tagline: input.tagline,
          mode: input.mode,
          venue: input.venue,
          startsAt: toDate(input.startsAt),
          endsAt: toDate(input.endsAt),
          themeColor: input.themeColor,
          logoUrl: input.logoUrl || null,
          accessPasswordHash: input.accessPassword ? await hashPassword(input.accessPassword) : null,
          checkinFields: fieldsFor(input),
          stampGoal: input.stampGoal,
          ...modulesOf(input),
          onsiteCode: newOnsiteCode(),
          regToken: randomToken(24),
          screenToken: randomToken(18),
          createdBy: admin.id,
        })
        .returning({ id: events.id })
    )[0];
    id = row.id;
    await db.insert(eventMembers).values({ eventId: id, userId: admin.id, role: "owner" });
    await db.insert(eventState).values({ eventId: id, scene: { type: "checkin" } });
    await audit(id, { type: "admin", id: admin.id, name: admin.name }, "event.create", { code }, await clientIp());
  } catch (e) {
    return fail(e);
  }
  redirect(`/admin/events/${id}`);
}

export async function updateEventAction(eventId: string, _: FormState, form: FormData): Promise<FormState> {
  try {
    const { admin } = await requireEventRole(eventId, "admin");
    const input = eventSchema.parse(Object.fromEntries(form));
    const db = await getDb();
    const patch: Partial<typeof events.$inferInsert> = {
      name: input.name,
      tagline: input.tagline,
      mode: input.mode,
      venue: input.venue,
      startsAt: toDate(input.startsAt),
      endsAt: toDate(input.endsAt),
      themeColor: input.themeColor,
      logoUrl: input.logoUrl || null,
      stampGoal: input.stampGoal,
      ...modulesOf(input),
      updatedAt: new Date(),
    };
    if (input.status) patch.status = input.status;
    if (input.clearPassword === "on") patch.accessPasswordHash = null;
    else if (input.accessPassword) patch.accessPasswordHash = await hashPassword(input.accessPassword);
    const row = (await db.update(events).set(patch).where(eq(events.id, eventId)).returning({ code: events.code }))[0];
    invalidateEventCache(row?.code);
    await audit(eventId, { type: "admin", id: admin.id, name: admin.name }, "event.update", { fields: Object.keys(patch) }, await clientIp());
    await publish(eventId, "event.updated", {}, { bumpVersion: true });
    revalidatePath(`/admin/events/${eventId}`);
    return { ok: "已儲存" };
  } catch (e) {
    return fail(e);
  }
}

export async function rotateScreenTokenAction(eventId: string) {
  const { admin } = await requireEventRole(eventId, "admin");
  const db = await getDb();
  const row = (
    await db.update(events).set({ screenToken: randomToken(18) }).where(eq(events.id, eventId)).returning({ code: events.code })
  )[0];
  invalidateEventCache(row?.code);
  await audit(eventId, { type: "admin", id: admin.id, name: admin.name }, "screen.rotate_token");
  revalidatePath(`/admin/events/${eventId}`);
}

/* ------------------------------ 主持人控制 ------------------------------ */

const sceneSchema: z.ZodType<Scene> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("idle") }),
  z.object({ type: z.literal("checkin") }),
  z.object({ type: z.literal("leaderboard") }),
  z.object({ type: z.literal("stamps") }),
  z.object({ type: z.literal("poll"), pollId: z.uuid() }),
  z.object({ type: z.literal("quiz"), questionId: z.uuid() }),
  z.object({ type: z.literal("draw"), prizeId: z.uuid() }),
]);

export async function setSceneAction(eventId: string, scene: Scene): Promise<FormState> {
  try {
    const { admin } = await requireEventRole(eventId, "host");
    const parsed = sceneSchema.parse(scene);
    const db = await getDb();
    await db.update(eventState).set({ scene: parsed }).where(eq(eventState.eventId, eventId));
    await publish(eventId, "scene.changed", { scene: parsed }, { bumpVersion: true });
    await audit(eventId, { type: "admin", id: admin.id, name: admin.name }, "scene.change", { scene: parsed });
    revalidatePath(`/admin/events/${eventId}`);
    return { ok: "已切換" };
  } catch (e) {
    return fail(e);
  }
}
