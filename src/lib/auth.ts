import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq, gt } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { getDb } from "@/db";
import { adminSessions, adminUsers, eventMembers, type MemberRole } from "@/db/schema";
import { randomToken, sha256 } from "./crypto";
import { err } from "./http";

const ADMIN_COOKIE = "el_admin";
const SESSION_DAYS = 7;

export type AdminUser = { id: string; email: string; name: string; isSuperAdmin: boolean };

export async function hashPassword(pw: string) {
  return bcrypt.hash(pw, 11);
}

export async function verifyPassword(pw: string, hash: string) {
  return bcrypt.compare(pw, hash);
}

export async function createAdminSession(userId: string) {
  const db = await getDb();
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await db.insert(adminSessions).values({ id: sha256(token), userId, expiresAt });
  (await cookies()).set(ADMIN_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function destroyAdminSession() {
  const jar = await cookies();
  const token = jar.get(ADMIN_COOKIE)?.value;
  if (token) {
    const db = await getDb();
    await db.delete(adminSessions).where(eq(adminSessions.id, sha256(token)));
  }
  jar.delete(ADMIN_COOKIE);
}

export async function getAdmin(): Promise<AdminUser | null> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token) return null;
  const db = await getDb();
  const rows = await db
    .select({ id: adminUsers.id, email: adminUsers.email, name: adminUsers.name, isSuperAdmin: adminUsers.isSuperAdmin })
    .from(adminSessions)
    .innerJoin(adminUsers, eq(adminUsers.id, adminSessions.userId))
    .where(and(eq(adminSessions.id, sha256(token)), gt(adminSessions.expiresAt, new Date())))
    .limit(1);
  return rows[0] ?? null;
}

/** 頁面用：未登入導向登入頁 */
export async function requireAdminPage(): Promise<AdminUser> {
  const admin = await getAdmin();
  if (!admin) redirect("/admin/login");
  return admin;
}

/** API / Server Action 用：未登入丟出 401 */
export async function requireAdmin(): Promise<AdminUser> {
  const admin = await getAdmin();
  if (!admin) throw err.auth();
  return admin;
}

const RANK: Record<MemberRole, number> = { staff: 1, host: 2, admin: 3, owner: 4 };

export async function getEventRole(admin: AdminUser, eventId: string): Promise<MemberRole | null> {
  if (admin.isSuperAdmin) return "owner";
  const db = await getDb();
  const rows = await db
    .select({ role: eventMembers.role })
    .from(eventMembers)
    .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, admin.id)))
    .limit(1);
  return rows[0]?.role ?? null;
}

/** 檢查目前管理者在此活動的角色是否達到 min（staff < host < admin < owner） */
export async function requireEventRole(eventId: string, min: MemberRole): Promise<{ admin: AdminUser; role: MemberRole }> {
  const admin = await requireAdmin();
  const role = await getEventRole(admin, eventId);
  if (!role || RANK[role] < RANK[min]) throw err.forbidden();
  return { admin, role };
}

export function roleAtLeast(role: MemberRole | null, min: MemberRole) {
  return !!role && RANK[role] >= RANK[min];
}
