import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, cx } from "@/components/ui";
import { changeRoleAction, inviteMemberAction, removeMemberAction, revokeInviteAction } from "@/app/admin/member-actions";
import { getEventRole, requireAdminPage } from "@/lib/auth";
import { ROLES, ROLE_DESC, ROLE_EMOJI, ROLE_LABEL, assignableRoles, canManageRole, roleAtLeast } from "@/lib/roles";
import { fmtDay, fmtTime } from "@/lib/tz";
import { getEventById } from "@/server/events";
import { listMembers, listPendingInvites } from "@/server/members";
import { ConfirmButton, InviteForm, RoleSelect } from "./member-ui";

export const metadata: Metadata = { title: "成員與權限" };

const ROLE_BG = { owner: "bg-yellow", admin: "bg-grape-soft", host: "bg-sky-soft", staff: "bg-mint-soft" } as const;

export default async function MembersPage({ params }: PageProps<"/admin/events/[id]/members">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = await requireAdminPage();
  const role = await getEventRole(admin, id);
  // 成員名單含 Email，只給活動管理者（admin 以上）
  if (!roleAtLeast(role, "admin")) notFound();
  const event = await getEventById(id);
  if (!event) notFound();

  const [members, invites] = await Promise.all([listMembers(event.id), listPendingInvites(event.id)]);
  const roles = assignableRoles(role);

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/admin/events/${event.id}`} className="font-bold text-ink-soft hover:text-ink">
          ← 回活動控制台
        </Link>
        <h1 className="mt-3 text-3xl font-black">
          👥 成員與<span className="highlight">權限</span>
        </h1>
        <p className="mt-1 font-semibold text-ink-soft">{event.name}・邀請同事一起控場，每個人只看得到自己被加入的活動</p>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <section className="sticker p-0" aria-labelledby="members-h">
            <h2 id="members-h" className="border-b-[2.5px] border-ink px-5 py-4 text-xl font-black">
              成員 <span className="font-display text-ink-soft">{members.length}</span>
            </h2>
            <ul>
              {members.map((m) => {
                const self = m.userId === admin.id;
                const manageable = !self && canManageRole(role, m.role);
                return (
                  <li key={m.userId} className={cx("flex flex-wrap items-center gap-3 border-b border-ink/10 px-5 py-3 last:border-0", m.disabled && "opacity-60")}>
                    <span className={cx("grid h-11 w-11 shrink-0 place-items-center rounded-full border-2 border-ink text-lg font-black", ROLE_BG[m.role])} aria-hidden>
                      {m.name.slice(0, 1)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 font-black">
                        {m.name}
                        {self && <Badge tone="ink" className="!px-2 !text-xs">你</Badge>}
                        {m.isSuperAdmin && <Badge tone="white" className="!px-2 !text-xs">系統管理員</Badge>}
                        {m.disabled && <Badge tone="pink" className="!px-2 !text-xs">已停用</Badge>}
                      </p>
                      <p className="truncate text-sm font-semibold text-ink-soft">{m.email}</p>
                    </div>
                    {manageable ? (
                      <div className="flex items-start gap-2">
                        <RoleSelect action={changeRoleAction.bind(null, event.id, m.userId)} role={m.role} roles={roles} label={`${m.name} 的角色`} />
                        <ConfirmButton action={removeMemberAction.bind(null, event.id, m.userId)} label="移除" confirm={`確定要把 ${m.name} 移出這個活動？移除後對方將看不到此活動。`} />
                      </div>
                    ) : (
                      <Badge tone="white">
                        {ROLE_EMOJI[m.role]} {ROLE_LABEL[m.role]}
                      </Badge>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          {invites.length > 0 && (
            <section className="sticker p-0" aria-labelledby="invites-h">
              <h2 id="invites-h" className="border-b-[2.5px] border-ink px-5 py-4 text-xl font-black">
                等待接受的邀請 <span className="font-display text-ink-soft">{invites.length}</span>
              </h2>
              <ul>
                {invites.map((inv) => (
                  <li key={inv.id} className="flex flex-wrap items-center gap-3 border-b border-ink/10 px-5 py-3 last:border-0">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full border-2 border-dashed border-ink/40 text-lg" aria-hidden>
                      ✉️
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-black">{inv.email}</p>
                      <p className="text-sm font-semibold text-ink-soft">
                        {ROLE_EMOJI[inv.role]} {ROLE_LABEL[inv.role]}・{fmtDay(inv.expiresAt)} {fmtTime(inv.expiresAt)} 前有效
                      </p>
                    </div>
                    {canManageRole(role, inv.role) && (
                      <ConfirmButton action={revokeInviteAction.bind(null, event.id, inv.id)} label="取消邀請" confirm={`確定取消給 ${inv.email} 的邀請？已傳出的連結會立即失效。`} />
                    )}
                  </li>
                ))}
              </ul>
              <p className="border-t border-ink/10 px-5 py-3 text-sm font-semibold text-ink-soft">連結遺失了？用同一個 Email 再邀請一次，就會產生新連結並讓舊連結失效。</p>
            </section>
          )}
        </div>

        <aside className="space-y-6">
          <section className="sticker p-5" aria-labelledby="invite-h">
            <h2 id="invite-h" className="text-xl font-black">
              ＋ 邀請<span className="highlight">成員</span>
            </h2>
            <div className="mt-4">
              <InviteForm action={inviteMemberAction.bind(null, event.id)} roles={roles} />
            </div>
          </section>

          <section className="sticker bg-cream p-5" aria-labelledby="roles-h">
            <h2 id="roles-h" className="text-lg font-black">
              角色可以做什麼
            </h2>
            <ul className="mt-3 space-y-3">
              {ROLES.map((r) => (
                <li key={r} className="flex gap-3">
                  <span className={cx("grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 border-ink", ROLE_BG[r])} aria-hidden>
                    {ROLE_EMOJI[r]}
                  </span>
                  <span>
                    <span className="block font-black">{ROLE_LABEL[r]}</span>
                    <span className="text-sm font-semibold text-ink-soft">{ROLE_DESC[r]}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs font-semibold text-ink-soft">上層角色包含下層所有權限。管理者可以邀請、調整主持人與工作人員；擁有者可以管理所有人。活動至少要保留一位擁有者。</p>
          </section>
        </aside>
      </div>
    </div>
  );
}
