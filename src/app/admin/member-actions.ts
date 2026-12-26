"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { adminUsers } from "@/db/schema";
import { audit } from "@/lib/audit";
import { createAdminSession, currentSessionId, requireAdmin, requireEventRole, verifyPassword } from "@/lib/auth";
import { sha256 } from "@/lib/crypto";
import { ApiError, clientIp } from "@/lib/http";
import { mailReady } from "@/lib/mailer";
import { rateLimit } from "@/lib/ratelimit";
import { ROLES } from "@/lib/roles";
import { baseUrl, mailBaseUrl } from "@/lib/url";
import { acceptLink, addMember, changeRole, createResetLink, removeMember, revokeInvite, setAccountDisabled, setOwnPassword } from "@/server/members";
import { requestPasswordReset } from "@/server/password-reset";
import type { FormState } from "./actions";

/** 表單結果；產生連結時一併回傳（只在這次回應中出現，資料庫只存雜湊） */
export type LinkState = { error?: string; ok?: string; link?: string } | undefined;

const roleSchema = z.enum(ROLES, { message: "請選擇角色" });
const passwordSchema = z.string().min(10, "密碼至少 10 個字元").max(72, "密碼最多 72 個字元");

function fail(e: unknown): { error: string } {
  if (e instanceof ApiError) return { error: e.message };
  if (e instanceof z.ZodError) return { error: e.issues[0]?.message ?? "輸入格式錯誤" };
  console.error(e);
  return { error: "系統忙碌中，請稍後再試" };
}

const actorOf = (a: { id: string; name: string }) => ({ type: "admin" as const, id: a.id, name: a.name });
const membersPath = (eventId: string) => revalidatePath(`/admin/events/${eventId}/members`);

/* ------------------------------ 活動成員 ------------------------------ */

export async function inviteMemberAction(eventId: string, _: LinkState, form: FormData): Promise<LinkState> {
  try {
    const actor = await requireEventRole(eventId, "admin");
    await rateLimit(`invite:${actor.admin.id}`, 30, 3600);
    const input = z
      .object({ email: z.string().trim().toLowerCase().email("Email 格式不正確").max(200), role: roleSchema })
      .parse({ email: form.get("email"), role: form.get("role") });
    const r = await addMember(eventId, actor, input.email, input.role);
    const ip = await clientIp();
    membersPath(eventId);
    if (r.kind === "added") {
      await audit(eventId, actorOf(actor.admin), "member.add", { userId: r.userId, name: r.name, role: input.role }, ip);
      return { ok: `${r.name} 已有帳號，已直接加入活動` };
    }
    await audit(eventId, actorOf(actor.admin), "member.invite", { email: input.email, role: input.role }, ip);
    return { ok: `已產生 ${input.email} 的邀請連結`, link: `${await baseUrl()}/admin/invite/${r.token}` };
  } catch (e) {
    return fail(e);
  }
}

export async function changeRoleAction(eventId: string, userId: string, _: FormState, form: FormData): Promise<FormState> {
  try {
    const actor = await requireEventRole(eventId, "admin");
    const role = roleSchema.parse(form.get("role"));
    const r = await changeRole(eventId, actor, userId, role);
    if (r.from !== r.to) await audit(eventId, actorOf(actor.admin), "member.role", { userId, ...r }, await clientIp());
    membersPath(eventId);
    return { ok: "已更新" };
  } catch (e) {
    return fail(e);
  }
}

export async function removeMemberAction(eventId: string, userId: string): Promise<FormState> {
  try {
    const actor = await requireEventRole(eventId, "admin");
    const r = await removeMember(eventId, actor, userId);
    await audit(eventId, actorOf(actor.admin), "member.remove", { userId, ...r }, await clientIp());
    membersPath(eventId);
    return { ok: `已移除 ${r.name}` };
  } catch (e) {
    return fail(e);
  }
}

export async function revokeInviteAction(eventId: string, inviteId: string): Promise<FormState> {
  try {
    const actor = await requireEventRole(eventId, "admin");
    const r = await revokeInvite(eventId, actor, inviteId);
    await audit(eventId, actorOf(actor.admin), "member.invite_revoke", r, await clientIp());
    membersPath(eventId);
    return { ok: "已取消邀請" };
  } catch (e) {
    return fail(e);
  }
}

/* ------------------------------ 使用邀請／重設連結（不需登入） ------------------------------ */

export async function acceptLinkAction(token: string, _: FormState, form: FormData): Promise<FormState> {
  let to = "/admin";
  try {
    const ip = await clientIp();
    await rateLimit(`accept:${ip}`, 10, 300);
    const input = z
      .object({
        name: z.string().trim().max(30, "名字最多 30 字").optional(),
        password: passwordSchema,
        confirm: z.string(),
      })
      .refine((v) => v.password === v.confirm, { message: "兩次輸入的密碼不一致" })
      .parse({ name: form.get("name") ?? undefined, password: form.get("password"), confirm: form.get("confirm") });
    const r = await acceptLink(token, input);
    const who = { type: "admin" as const, id: r.userId, name: r.name };
    if (r.kind === "reset") {
      await audit(null, who, "account.password_reset", {}, ip);
      await createAdminSession(r.userId);
    } else if (r.existing) {
      // 這個 Email 已有帳號：只加入活動，請本人用原本的密碼登入
      await audit(r.eventId, who, "member.invite_accept", { role: r.role, existing: true }, ip);
      to = "/admin/login";
    } else {
      await audit(r.eventId, who, "member.invite_accept", { role: r.role }, ip);
      await createAdminSession(r.userId);
      to = `/admin/events/${r.eventId}`;
    }
  } catch (e) {
    return fail(e);
  }
  redirect(to);
}

/* ------------------------------ 忘記密碼（不需登入） ------------------------------ */

/**
 * 不論帳號是否存在都回覆相同訊息，且在回應之後才查帳號與寄信，
 * 避免從內容或回應時間試探哪些 Email 有後台帳號。
 */
export async function forgotPasswordAction(_: FormState, form: FormData): Promise<FormState> {
  try {
    const ip = await clientIp();
    await rateLimit(`forgot:${ip}`, 5, 900);
    const email = z.string().trim().toLowerCase().email("Email 格式不正確").max(200).parse(form.get("email"));
    await rateLimit(`forgot:mail:${sha256(email)}`, 3, 3600);
    const base = await mailBaseUrl();
    if (!base || !(await mailReady())) return { error: "目前無法寄信，請稍後再試或聯絡系統管理員" };
    after(async () => {
      try {
        await requestPasswordReset(email, base, ip);
      } catch (e) {
        console.error("[password-reset]", e);
      }
    });
    return { ok: email };
  } catch (e) {
    return fail(e);
  }
}

/* ------------------------------ 帳號（系統管理員） ------------------------------ */

export async function setAccountDisabledAction(userId: string, disabled: boolean): Promise<FormState> {
  try {
    const admin = await requireAdmin();
    const r = await setAccountDisabled(admin, userId, disabled);
    await audit(null, actorOf(admin), disabled ? "account.disable" : "account.enable", { userId, name: r.name }, await clientIp());
    revalidatePath("/admin/accounts");
    return { ok: disabled ? `已停用 ${r.name}` : `已啟用 ${r.name}` };
  } catch (e) {
    return fail(e);
  }
}

export async function resetLinkAction(userId: string): Promise<LinkState> {
  try {
    const admin = await requireAdmin();
    await rateLimit(`reset-link:${admin.id}`, 20, 3600);
    const r = await createResetLink(admin, userId);
    await audit(null, actorOf(admin), "account.reset_link", { userId, name: r.name }, await clientIp());
    return { ok: `已產生 ${r.name} 的重設密碼連結`, link: `${await baseUrl()}/admin/invite/${r.token}` };
  } catch (e) {
    return fail(e);
  }
}

/* ------------------------------ 自己的帳號 ------------------------------ */

export async function changePasswordAction(_: FormState, form: FormData): Promise<FormState> {
  try {
    const admin = await requireAdmin();
    await rateLimit(`chpw:${admin.id}`, 5, 300);
    const input = z
      .object({ current: z.string().min(1, "請輸入目前的密碼"), password: passwordSchema, confirm: z.string() })
      .refine((v) => v.password === v.confirm, { message: "兩次輸入的新密碼不一致" })
      .parse({ current: form.get("current"), password: form.get("password"), confirm: form.get("confirm") });
    const db = await getDb();
    const user = (await db.select({ hash: adminUsers.passwordHash }).from(adminUsers).where(eq(adminUsers.id, admin.id)).limit(1))[0];
    if (!user || !(await verifyPassword(input.current, user.hash))) return { error: "目前的密碼不正確" };
    await setOwnPassword(admin.id, input.password, await currentSessionId());
    await audit(null, actorOf(admin), "account.password_change", {}, await clientIp());
    return { ok: "密碼已更新，其他裝置已登出" };
  } catch (e) {
    return fail(e);
  }
}
