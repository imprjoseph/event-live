import "server-only";
import { and, asc, count, desc, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { adminInvites, adminSessions, adminUsers, eventMembers, events, type MemberRole } from "@/db/schema";
import { hashPassword, type AdminUser } from "@/lib/auth";
import { randomToken, sha256 } from "@/lib/crypto";
import { err } from "@/lib/http";
import { assignableRoles, canManageRole } from "@/lib/roles";

/** 邀請與重設密碼連結的有效時間 */
export const LINK_TTL_HOURS = 72;

export type Actor = { admin: AdminUser; role: MemberRole };

export type MemberRow = {
  userId: string;
  name: string;
  email: string;
  role: MemberRole;
  disabled: boolean;
  isSuperAdmin: boolean;
};

export type PendingInvite = { id: string; email: string; role: MemberRole; expiresAt: Date; createdAt: Date };

const normEmail = (s: string) => s.trim().toLowerCase();

/* ------------------------------ 活動成員 ------------------------------ */

export async function listMembers(eventId: string): Promise<MemberRow[]> {
  const db = await getDb();
  const rows = await db
    .select({
      userId: adminUsers.id,
      name: adminUsers.name,
      email: adminUsers.email,
      role: eventMembers.role,
      disabledAt: adminUsers.disabledAt,
      isSuperAdmin: adminUsers.isSuperAdmin,
    })
    .from(eventMembers)
    .innerJoin(adminUsers, eq(adminUsers.id, eventMembers.userId))
    .where(eq(eventMembers.eventId, eventId))
    .orderBy(sql`case ${eventMembers.role} when 'owner' then 0 when 'admin' then 1 when 'host' then 2 else 3 end`, asc(adminUsers.name));
  return rows.map(({ disabledAt, ...r }) => ({ ...r, disabled: !!disabledAt }));
}

export async function listPendingInvites(eventId: string): Promise<PendingInvite[]> {
  const db = await getDb();
  const rows = await db
    .select({ id: adminInvites.id, email: adminInvites.email, role: adminInvites.role, expiresAt: adminInvites.expiresAt, createdAt: adminInvites.createdAt })
    .from(adminInvites)
    .where(and(eq(adminInvites.eventId, eventId), eq(adminInvites.kind, "invite"), isNull(adminInvites.usedAt), gt(adminInvites.expiresAt, new Date())))
    .orderBy(desc(adminInvites.createdAt));
  return rows.map((r) => ({ ...r, role: r.role ?? "staff" }));
}

export async function newLink(values: Omit<typeof adminInvites.$inferInsert, "tokenHash" | "expiresAt">, ttlMs = LINK_TTL_HOURS * 3600_000) {
  const db = await getDb();
  const token = randomToken(32);
  const [row] = await db
    .insert(adminInvites)
    .values({ ...values, tokenHash: sha256(token), expiresAt: new Date(Date.now() + ttlMs) })
    .returning({ id: adminInvites.id });
  return { id: row.id, token };
}

export type AddResult = { kind: "added"; userId: string; name: string } | { kind: "invited"; token: string };

/**
 * 以 Email 加入成員：已有帳號直接加入；沒有帳號則產生一次性邀請連結。
 * 同一個 Email 重新邀請時，舊的連結會失效。
 */
export async function addMember(eventId: string, actor: Actor, emailRaw: string, role: MemberRole): Promise<AddResult> {
  if (!assignableRoles(actor.role).includes(role)) throw err.forbidden("你的角色無法指派這個權限");
  const email = normEmail(emailRaw);
  const db = await getDb();
  const user = (await db.select({ id: adminUsers.id, name: adminUsers.name }).from(adminUsers).where(eq(adminUsers.email, email)).limit(1))[0];
  if (user) {
    const inserted = await db.insert(eventMembers).values({ eventId, userId: user.id, role }).onConflictDoNothing().returning({ userId: eventMembers.userId });
    if (!inserted.length) throw err.conflict("這個帳號已經是活動成員，要調整權限請直接修改角色");
    await db.delete(adminInvites).where(and(eq(adminInvites.eventId, eventId), eq(adminInvites.email, email), isNull(adminInvites.usedAt)));
    return { kind: "added", userId: user.id, name: user.name };
  }
  await db.delete(adminInvites).where(and(eq(adminInvites.eventId, eventId), eq(adminInvites.email, email), eq(adminInvites.kind, "invite"), isNull(adminInvites.usedAt)));
  const { token } = await newLink({ kind: "invite", email, eventId, role, createdBy: actor.admin.id });
  return { kind: "invited", token };
}

async function memberOf(eventId: string, userId: string) {
  const db = await getDb();
  return (
    await db
      .select({ role: eventMembers.role, name: adminUsers.name })
      .from(eventMembers)
      .innerJoin(adminUsers, eq(adminUsers.id, eventMembers.userId))
      .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, userId)))
      .limit(1)
  )[0];
}

async function ownerCount(eventId: string) {
  const db = await getDb();
  const [r] = await db
    .select({ n: count() })
    .from(eventMembers)
    .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.role, "owner")));
  return r?.n ?? 0;
}

/** 調整成員角色：不能改自己；管理者只能調整主持人／工作人員；活動至少保留一位擁有者 */
export async function changeRole(eventId: string, actor: Actor, userId: string, role: MemberRole) {
  if (userId === actor.admin.id) throw err.bad("不能修改自己的角色");
  const target = await memberOf(eventId, userId);
  if (!target) throw err.notFound("找不到這位成員");
  if (!canManageRole(actor.role, target.role) || !assignableRoles(actor.role).includes(role)) throw err.forbidden("你的角色無法調整這位成員");
  if (target.role === role) return { name: target.name, from: role, to: role };
  if (target.role === "owner" && (await ownerCount(eventId)) <= 1) throw err.conflict("活動至少要有一位擁有者");
  const db = await getDb();
  await db.update(eventMembers).set({ role }).where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, userId)));
  return { name: target.name, from: target.role, to: role };
}

export async function removeMember(eventId: string, actor: Actor, userId: string) {
  if (userId === actor.admin.id) throw err.bad("不能移除自己");
  const target = await memberOf(eventId, userId);
  if (!target) throw err.notFound("找不到這位成員");
  if (!canManageRole(actor.role, target.role)) throw err.forbidden("你的角色無法移除這位成員");
  if (target.role === "owner" && (await ownerCount(eventId)) <= 1) throw err.conflict("活動至少要有一位擁有者");
  const db = await getDb();
  await db.delete(eventMembers).where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, userId)));
  return { name: target.name, role: target.role };
}

export async function revokeInvite(eventId: string, actor: Actor, inviteId: string) {
  const db = await getDb();
  const inv = (
    await db
      .select({ email: adminInvites.email, role: adminInvites.role })
      .from(adminInvites)
      .where(and(eq(adminInvites.id, inviteId), eq(adminInvites.eventId, eventId), eq(adminInvites.kind, "invite"), isNull(adminInvites.usedAt)))
      .limit(1)
  )[0];
  if (!inv) throw err.notFound("邀請已失效或已被使用");
  if (!canManageRole(actor.role, inv.role ?? "staff")) throw err.forbidden("你的角色無法取消這個邀請");
  await db.delete(adminInvites).where(eq(adminInvites.id, inviteId));
  return { email: inv.email, role: inv.role };
}

/* ------------------------------ 一次性連結 ------------------------------ */

export type LinkInfo = {
  id: string;
  kind: "invite" | "reset";
  email: string;
  role: MemberRole | null;
  eventId: string | null;
  eventName: string | null;
  userId: string | null;
  userName: string | null;
  expiresAt: Date;
};

/** 依原始 token 查詢仍有效的連結（未使用、未過期；重設連結的帳號不可為停用） */
export async function getLink(token: string): Promise<LinkInfo | null> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const db = await getDb();
  const row = (
    await db
      .select({
        id: adminInvites.id,
        kind: adminInvites.kind,
        email: adminInvites.email,
        role: adminInvites.role,
        eventId: adminInvites.eventId,
        eventName: events.name,
        userId: adminInvites.userId,
        userName: adminUsers.name,
        userDisabled: adminUsers.disabledAt,
        expiresAt: adminInvites.expiresAt,
      })
      .from(adminInvites)
      .leftJoin(events, eq(events.id, adminInvites.eventId))
      .leftJoin(adminUsers, eq(adminUsers.id, adminInvites.userId))
      .where(and(eq(adminInvites.tokenHash, sha256(token)), isNull(adminInvites.usedAt), gt(adminInvites.expiresAt, new Date())))
      .limit(1)
  )[0];
  if (!row) return null;
  if (row.kind === "reset" && (!row.userId || row.userDisabled)) return null;
  if (row.kind === "invite" && !row.eventId) return null;
  return {
    id: row.id,
    kind: row.kind,
    email: row.email,
    role: row.role,
    eventId: row.eventId,
    eventName: row.eventName,
    userId: row.userId,
    userName: row.userName,
    expiresAt: row.expiresAt,
  };
}

export type AcceptResult = { userId: string; name: string; eventId: string | null; role: MemberRole | null; existing: boolean; kind: "invite" | "reset" };

/**
 * 使用連結：先以條件式更新把連結標記為已使用（同一連結只會成功一次），再建立帳號／更新密碼。
 * 邀請時若這個 Email 在這段期間已有帳號，只把該帳號加入活動，不建立新帳號、也不幫他登入。
 */
export async function acceptLink(token: string, input: { name?: string; password: string }): Promise<AcceptResult> {
  const info = await getLink(token);
  if (!info) throw err.bad("連結已失效或已被使用，請重新取得連結");
  const passwordHash = await hashPassword(input.password);
  const db = await getDb();
  return db.transaction(async (tx) => {
    const used = await tx
      .update(adminInvites)
      .set({ usedAt: new Date() })
      .where(and(eq(adminInvites.id, info.id), isNull(adminInvites.usedAt), gt(adminInvites.expiresAt, new Date())))
      .returning({ id: adminInvites.id });
    if (!used.length) throw err.bad("連結已失效或已被使用，請重新取得連結");

    if (info.kind === "reset") {
      await tx.update(adminUsers).set({ passwordHash }).where(eq(adminUsers.id, info.userId!));
      await tx.delete(adminSessions).where(eq(adminSessions.userId, info.userId!));
      return { userId: info.userId!, name: info.userName ?? "", eventId: null, role: null, existing: true, kind: "reset" as const };
    }

    const role = info.role ?? "staff";
    const existing = (await tx.select({ id: adminUsers.id, name: adminUsers.name }).from(adminUsers).where(eq(adminUsers.email, info.email)).limit(1))[0];
    if (existing) {
      await tx.insert(eventMembers).values({ eventId: info.eventId!, userId: existing.id, role }).onConflictDoNothing();
      return { userId: existing.id, name: existing.name, eventId: info.eventId, role, existing: true, kind: "invite" as const };
    }
    const name = (input.name ?? "").trim();
    if (!name) throw err.bad("請輸入你的名字");
    const [user] = await tx.insert(adminUsers).values({ email: info.email, name, passwordHash }).returning({ id: adminUsers.id });
    await tx.insert(eventMembers).values({ eventId: info.eventId!, userId: user.id, role });
    return { userId: user.id, name, eventId: info.eventId, role, existing: false, kind: "invite" as const };
  });
}

/* ------------------------------ 帳號管理（系統管理員） ------------------------------ */

export type AccountRow = {
  id: string;
  name: string;
  email: string;
  isSuperAdmin: boolean;
  disabled: boolean;
  createdAt: Date;
  events: number;
};

export async function listAccounts(): Promise<AccountRow[]> {
  const db = await getDb();
  const users = await db
    .select({ id: adminUsers.id, name: adminUsers.name, email: adminUsers.email, isSuperAdmin: adminUsers.isSuperAdmin, disabledAt: adminUsers.disabledAt, createdAt: adminUsers.createdAt })
    .from(adminUsers)
    .orderBy(asc(adminUsers.createdAt));
  const counts = users.length
    ? await db
        .select({ userId: eventMembers.userId, n: count() })
        .from(eventMembers)
        .where(inArray(eventMembers.userId, users.map((u) => u.id)))
        .groupBy(eventMembers.userId)
    : [];
  const n = new Map(counts.map((c) => [c.userId, c.n]));
  return users.map(({ disabledAt, ...u }) => ({ ...u, disabled: !!disabledAt, events: n.get(u.id) ?? 0 }));
}

async function manageableAccount(actor: AdminUser, userId: string) {
  if (!actor.isSuperAdmin) throw err.forbidden();
  if (userId === actor.id) throw err.bad("不能對自己的帳號執行這個操作");
  const db = await getDb();
  const user = (await db.select().from(adminUsers).where(eq(adminUsers.id, userId)).limit(1))[0];
  if (!user) throw err.notFound("找不到這個帳號");
  if (user.isSuperAdmin) throw err.forbidden("系統管理員帳號只能由主機上的設定調整");
  return user;
}

/** 停用／啟用帳號；停用時立即登出所有裝置並作廢尚未使用的重設連結 */
export async function setAccountDisabled(actor: AdminUser, userId: string, disabled: boolean) {
  const user = await manageableAccount(actor, userId);
  const db = await getDb();
  await db.update(adminUsers).set({ disabledAt: disabled ? new Date() : null }).where(eq(adminUsers.id, userId));
  if (disabled) {
    await db.delete(adminSessions).where(eq(adminSessions.userId, userId));
    await db.delete(adminInvites).where(and(eq(adminInvites.userId, userId), isNull(adminInvites.usedAt)));
  }
  return { name: user.name };
}

/** 產生重設密碼連結（舊的未使用連結作廢） */
export async function createResetLink(actor: AdminUser, userId: string) {
  const user = await manageableAccount(actor, userId);
  if (user.disabledAt) throw err.bad("帳號已停用，請先啟用再重設密碼");
  const db = await getDb();
  await db.delete(adminInvites).where(and(eq(adminInvites.userId, userId), eq(adminInvites.kind, "reset"), isNull(adminInvites.usedAt)));
  const { token } = await newLink({ kind: "reset", email: user.email, userId, createdBy: actor.id });
  return { name: user.name, token };
}

/** 變更自己的密碼後，登出其他裝置（保留目前這台），並作廢尚未使用的重設連結 */
export async function setOwnPassword(userId: string, password: string, keepSessionId: string | null) {
  const db = await getDb();
  await db.update(adminUsers).set({ passwordHash: await hashPassword(password) }).where(eq(adminUsers.id, userId));
  await db.delete(adminInvites).where(and(eq(adminInvites.userId, userId), eq(adminInvites.kind, "reset"), isNull(adminInvites.usedAt)));
  await db
    .delete(adminSessions)
    .where(keepSessionId ? and(eq(adminSessions.userId, userId), ne(adminSessions.id, keepSessionId)) : eq(adminSessions.userId, userId));
}
