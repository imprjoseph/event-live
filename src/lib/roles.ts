import type { MemberRole } from "@/db/schema";

/** 活動角色的權限規則（純函式，前後端與測試共用） */

export const ROLES = ["owner", "admin", "host", "staff"] as const satisfies readonly MemberRole[];

export const ROLE_RANK: Record<MemberRole, number> = { staff: 1, host: 2, admin: 3, owner: 4 };

export const ROLE_LABEL: Record<MemberRole, string> = { owner: "擁有者", admin: "管理者", host: "主持人", staff: "工作人員" };

export const ROLE_EMOJI: Record<MemberRole, string> = { owner: "👑", admin: "🛠️", host: "🎤", staff: "📋" };

/** 每個角色能做的事（上層角色包含下層所有權限） */
export const ROLE_DESC: Record<MemberRole, string> = {
  owner: "全部權限，包含管理其他擁有者與管理者",
  admin: "修改活動設定、建立題目／獎項／攤位、匯出資料、看操作紀錄、邀請主持人與工作人員",
  host: "切換大螢幕、開始與截止投票、出題、抽獎、看成果報表",
  staff: "報到／領獎台核對、顯示報到碼看板",
};

export function isMemberRole(v: unknown): v is MemberRole {
  return typeof v === "string" && (ROLES as readonly string[]).includes(v);
}

export function roleAtLeast(role: MemberRole | null | undefined, min: MemberRole) {
  return !!role && ROLE_RANK[role] >= ROLE_RANK[min];
}

/** actor 可以指派的角色：擁有者可指派全部；管理者只能指派主持人與工作人員 */
export function assignableRoles(actor: MemberRole | null | undefined): MemberRole[] {
  if (actor === "owner") return [...ROLES];
  if (actor === "admin") return ["host", "staff"];
  return [];
}

/** actor 是否可以調整／移除目前角色為 target 的成員（或取消該角色的邀請） */
export function canManageRole(actor: MemberRole | null | undefined, target: MemberRole) {
  return assignableRoles(actor).includes(target);
}
