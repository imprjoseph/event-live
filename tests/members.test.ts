import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { adminInvites, adminSessions, adminUsers, eventMembers, events, type MemberRole } from "@/db/schema";
import type { AdminUser } from "@/lib/auth";
import { describeAudit } from "@/lib/audit-format";
import { assignableRoles, canManageRole } from "@/lib/roles";
import { buildResetEmail } from "@/lib/reset-email";
import { requestPasswordReset } from "@/server/password-reset";
import {
  acceptLink,
  addMember,
  changeRole,
  createResetLink,
  getLink,
  listMembers,
  listPendingInvites,
  removeMember,
  revokeInvite,
  setAccountDisabled,
  setOwnPassword,
} from "@/server/members";

describe("角色規則", () => {
  it("擁有者可指派全部角色；管理者只能指派主持人與工作人員；其他角色不能管理成員", () => {
    expect(assignableRoles("owner")).toEqual(["owner", "admin", "host", "staff"]);
    expect(assignableRoles("admin")).toEqual(["host", "staff"]);
    expect(assignableRoles("host")).toEqual([]);
    expect(assignableRoles(null)).toEqual([]);
    expect(canManageRole("admin", "admin")).toBe(false);
    expect(canManageRole("admin", "staff")).toBe(true);
    expect(canManageRole("owner", "owner")).toBe(true);
  });

  it("操作紀錄說明不顯示完整 Email", () => {
    expect(describeAudit("member.invite", { email: "newbie@example.com", role: "host" })).toBe("ne***@example.com・主持人");
    expect(describeAudit("member.role", { name: "小美", from: "staff", to: "host" })).toBe("小美 工作人員 → 主持人");
  });
});

describe("成員與邀請", () => {
  let eventId: string;
  let owner: AdminUser;
  let admin: AdminUser;
  let staff: AdminUser;
  let superAdmin: AdminUser;
  const as = (a: AdminUser, role: MemberRole) => ({ admin: a, role });

  async function user(email: string, name: string, isSuperAdmin = false): Promise<AdminUser> {
    const d = await getDb();
    const [u] = await d.insert(adminUsers).values({ email, name, passwordHash: "x", isSuperAdmin }).returning();
    return { id: u.id, email: u.email, name: u.name, isSuperAdmin: u.isSuperAdmin };
  }

  beforeAll(async () => {
    const d = await getDb();
    const [e] = await d.insert(events).values({ code: "t-members", name: "成員測試", checkinFields: [], screenToken: "x" }).returning();
    eventId = e.id;
    owner = await user("owner@example.com", "擁有者甲");
    admin = await user("admin@example.com", "管理者乙");
    staff = await user("staff@example.com", "工作人員丙");
    superAdmin = await user("root@example.com", "系統", true);
    await d.insert(eventMembers).values([
      { eventId, userId: owner.id, role: "owner" },
      { eventId, userId: admin.id, role: "admin" },
    ]);
  });

  it("已有帳號直接加入；重複加入會被擋下", async () => {
    const r = await addMember(eventId, as(admin, "admin"), " STAFF@example.com ", "staff");
    expect(r).toMatchObject({ kind: "added", name: "工作人員丙" });
    await expect(addMember(eventId, as(admin, "admin"), "staff@example.com", "host")).rejects.toMatchObject({ status: 409 });
  });

  it("管理者不能指派管理者，也不能調整或移除管理者以上的成員", async () => {
    await expect(addMember(eventId, as(admin, "admin"), "x@example.com", "admin")).rejects.toMatchObject({ status: 403 });
    await expect(changeRole(eventId, as(admin, "admin"), owner.id, "staff")).rejects.toMatchObject({ status: 403 });
    await expect(changeRole(eventId, as(admin, "admin"), staff.id, "admin")).rejects.toMatchObject({ status: 403 });
    await expect(removeMember(eventId, as(admin, "admin"), owner.id)).rejects.toMatchObject({ status: 403 });
    expect(await changeRole(eventId, as(admin, "admin"), staff.id, "host")).toMatchObject({ from: "staff", to: "host" });
  });

  it("不能改自己的角色；活動至少保留一位擁有者", async () => {
    await expect(changeRole(eventId, as(owner, "owner"), owner.id, "admin")).rejects.toMatchObject({ status: 400 });
    // 系統管理員（視同擁有者）也不能把唯一的擁有者降級或移除
    await expect(changeRole(eventId, as(superAdmin, "owner"), owner.id, "admin")).rejects.toMatchObject({ status: 409 });
    await expect(removeMember(eventId, as(superAdmin, "owner"), owner.id)).rejects.toMatchObject({ status: 409 });
    await changeRole(eventId, as(owner, "owner"), admin.id, "owner");
    expect(await changeRole(eventId, as(admin, "owner"), owner.id, "admin")).toMatchObject({ to: "admin" });
    await changeRole(eventId, as(admin, "owner"), owner.id, "owner");
    await changeRole(eventId, as(owner, "owner"), admin.id, "admin");
  });

  it("沒有帳號時產生邀請連結：只存雜湊、重新邀請會讓舊連結失效、使用一次即作廢", async () => {
    const first = await addMember(eventId, as(admin, "admin"), "new@example.com", "staff");
    if (first.kind !== "invited") throw new Error("expected invite");
    const d = await getDb();
    const stored = await d.select().from(adminInvites).where(eq(adminInvites.email, "new@example.com"));
    expect(stored).toHaveLength(1);
    expect(stored[0].tokenHash).not.toContain(first.token);

    const second = await addMember(eventId, as(admin, "admin"), "new@example.com", "host");
    if (second.kind !== "invited") throw new Error("expected invite");
    expect(await getLink(first.token)).toBeNull();
    expect(await getLink(second.token)).toMatchObject({ kind: "invite", role: "host", eventName: "成員測試" });
    expect(await listPendingInvites(eventId)).toHaveLength(1);

    const r = await acceptLink(second.token, { name: "新同事", password: "correct-horse-1" });
    expect(r).toMatchObject({ existing: false, role: "host" });
    await expect(acceptLink(second.token, { name: "第二次", password: "correct-horse-1" })).rejects.toMatchObject({ status: 400 });
    const members = await listMembers(eventId);
    expect(members.find((m) => m.userId === r.userId)).toMatchObject({ name: "新同事", role: "host", email: "new@example.com" });
    expect(await listPendingInvites(eventId)).toHaveLength(0);
  });

  it("同一連結同時送出兩次，只會建立一個帳號", async () => {
    const inv = await addMember(eventId, as(owner, "owner"), "race@example.com", "staff");
    if (inv.kind !== "invited") throw new Error("expected invite");
    const results = await Promise.allSettled([
      acceptLink(inv.token, { name: "A", password: "correct-horse-1" }),
      acceptLink(inv.token, { name: "B", password: "correct-horse-1" }),
    ]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const d = await getDb();
    expect(await d.select().from(adminUsers).where(eq(adminUsers.email, "race@example.com"))).toHaveLength(1);
  });

  it("管理者不能取消管理者等級的邀請；擁有者可以", async () => {
    const inv = await addMember(eventId, as(owner, "owner"), "boss2@example.com", "admin");
    if (inv.kind !== "invited") throw new Error("expected invite");
    const [row] = await listPendingInvites(eventId);
    await expect(revokeInvite(eventId, as(admin, "admin"), row.id)).rejects.toMatchObject({ status: 403 });
    await revokeInvite(eventId, as(owner, "owner"), row.id);
    expect(await getLink(inv.token)).toBeNull();
  });

  it("停用帳號：立即登出、重設連結作廢；系統管理員帳號與自己不能被停用", async () => {
    const d = await getDb();
    const reset = await createResetLink(superAdmin, staff.id);
    await d.insert(adminSessions).values({ id: "sess-staff", userId: staff.id, expiresAt: new Date(Date.now() + 3600_000) });
    await setAccountDisabled(superAdmin, staff.id, true);
    expect(await d.select().from(adminSessions).where(eq(adminSessions.userId, staff.id))).toHaveLength(0);
    expect(await getLink(reset.token)).toBeNull();
    await expect(createResetLink(superAdmin, staff.id)).rejects.toMatchObject({ status: 400 });
    await expect(setAccountDisabled(owner, staff.id, false)).rejects.toMatchObject({ status: 403 });
    await expect(setAccountDisabled(superAdmin, superAdmin.id, true)).rejects.toMatchObject({ status: 400 });
    const other = await user("root2@example.com", "系統二", true);
    await expect(setAccountDisabled(superAdmin, other.id, true)).rejects.toMatchObject({ status: 403 });
    await setAccountDisabled(superAdmin, staff.id, false);
  });

  it("重設密碼連結：更新密碼並登出所有裝置", async () => {
    const d = await getDb();
    await d.insert(adminSessions).values({ id: "sess-admin-old", userId: admin.id, expiresAt: new Date(Date.now() + 3600_000) });
    const { token } = await createResetLink(superAdmin, admin.id);
    expect(await getLink(token)).toMatchObject({ kind: "reset", userName: "管理者乙" });
    await acceptLink(token, { password: "brand-new-pass-1" });
    expect(await d.select().from(adminSessions).where(eq(adminSessions.userId, admin.id))).toHaveLength(0);
    const [u] = await d.select().from(adminUsers).where(eq(adminUsers.id, admin.id));
    expect(u.passwordHash).not.toBe("x");
  });

  it("變更自己的密碼時保留目前裝置、登出其他裝置", async () => {
    const d = await getDb();
    const exp = new Date(Date.now() + 3600_000);
    await d.insert(adminSessions).values([
      { id: "sess-owner-here", userId: owner.id, expiresAt: exp },
      { id: "sess-owner-phone", userId: owner.id, expiresAt: exp },
    ]);
    await setOwnPassword(owner.id, "another-pass-1", "sess-owner-here");
    const left = await d.select({ id: adminSessions.id }).from(adminSessions).where(eq(adminSessions.userId, owner.id));
    expect(left.map((s) => s.id)).toEqual(["sess-owner-here"]);
  });

  describe("忘記密碼", () => {
    const base = "https://hilive.example.com";
    const outbox: { to: string; text: string }[] = [];
    const send = async (m: { to: string; text: string }) => {
      outbox.push(m);
      return { via: "test" };
    };
    const lastToken = () => outbox.at(-1)!.text.match(/https:\/\/hilive\.example\.com\/admin\/invite\/([A-Za-z0-9_-]+)/)![1];

    it("系統管理員也能收到連結；60 分鐘內有效、用一次即失效，並登出所有裝置", async () => {
      const d = await getDb();
      await d.insert(adminSessions).values({ id: "sess-root", userId: superAdmin.id, expiresAt: new Date(Date.now() + 3600_000) });
      expect(await requestPasswordReset(" ROOT@example.com ", base, "test", send)).toBe("sent");
      expect(outbox.at(-1)!.to).toBe("root@example.com");
      const token = lastToken();
      const info = await getLink(token);
      expect(info).toMatchObject({ kind: "reset", userId: superAdmin.id });
      const minutes = (info!.expiresAt.getTime() - Date.now()) / 60_000;
      expect(minutes).toBeGreaterThan(58);
      expect(minutes).toBeLessThanOrEqual(60);
      await acceptLink(token, { password: "forgot-pass-123" });
      expect(await d.select().from(adminSessions).where(eq(adminSessions.userId, superAdmin.id))).toHaveLength(0);
      await expect(acceptLink(token, { password: "forgot-pass-456" })).rejects.toMatchObject({ status: 400 });
    });

    it("沒有帳號或已停用時不寄信、不建立連結", async () => {
      const d = await getDb();
      const off = await user("off@example.com", "停用者");
      await d.update(adminUsers).set({ disabledAt: new Date() }).where(eq(adminUsers.id, off.id));
      const n = outbox.length;
      expect(await requestPasswordReset("nobody@example.com", base, "test", send)).toBe("skipped");
      expect(await requestPasswordReset("off@example.com", base, "test", send)).toBe("skipped");
      expect(outbox).toHaveLength(n);
      expect(await d.select().from(adminInvites).where(eq(adminInvites.email, "off@example.com"))).toHaveLength(0);
    });

    it("重新申請後只有最新連結有效；寄送失敗時先前的連結仍可用", async () => {
      await requestPasswordReset("owner@example.com", base, "test", send);
      const first = lastToken();
      await requestPasswordReset("owner@example.com", base, "test", send);
      const second = lastToken();
      expect(await getLink(first)).toBeNull();
      const broken = async () => {
        throw new Error("smtp down");
      };
      expect(await requestPasswordReset("owner@example.com", base, "test", broken)).toBe("failed");
      expect(await getLink(second)).not.toBeNull();
      const d = await getDb();
      expect(await d.select().from(adminInvites).where(eq(adminInvites.userId, owner.id))).toHaveLength(1);
      await setOwnPassword(owner.id, "changed-myself-1", null);
      expect(await getLink(second)).toBeNull();
    });

    it("信件內容會跳脫 HTML", () => {
      const m = buildResetEmail({ name: "<b>x</b>", url: `${base}/admin/invite/abc`, minutes: 60 });
      expect(m.html).not.toContain("<b>x</b>");
      expect(m.text).toContain(`${base}/admin/invite/abc`);
    });
  });
});
