import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, cx } from "@/components/ui";
import { resetLinkAction, setAccountDisabledAction } from "@/app/admin/member-actions";
import { requireAdminPage } from "@/lib/auth";
import { fmtDay } from "@/lib/tz";
import { listAccounts } from "@/server/members";
import { ConfirmButton } from "../events/[id]/members/member-ui";
import ResetLinkButton from "./reset-link-button";

export const metadata: Metadata = { title: "帳號管理" };

/** 所有後台帳號（只給系統管理員）：停用／啟用、產生重設密碼連結 */
export default async function AccountsPage() {
  const admin = await requireAdminPage();
  if (!admin.isSuperAdmin) notFound();
  const accounts = await listAccounts();

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin" className="font-bold text-ink-soft hover:text-ink">
          ← 回活動列表
        </Link>
        <h1 className="mt-3 text-3xl font-black">
          🪪 帳號<span className="highlight">管理</span>
        </h1>
        <p className="mt-1 font-semibold text-ink-soft">新帳號由各活動的「成員與權限」邀請建立。停用的帳號會立即登出、無法再登入，但保留在各活動的紀錄中。</p>
      </div>

      <div className="sticker overflow-x-auto p-0">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="border-b-[2.5px] border-ink bg-cream text-xs font-black uppercase tracking-wide text-ink-soft">
            <tr>
              <th className="px-4 py-3">帳號</th>
              <th className="whitespace-nowrap px-4 py-3 text-right">參與活動</th>
              <th className="whitespace-nowrap px-4 py-3">建立日期</th>
              <th className="px-4 py-3 text-right">操作</th>
            </tr>
          </thead>
          <tbody>
            {accounts.map((a) => {
              const self = a.id === admin.id;
              return (
                <tr key={a.id} className={cx("border-b border-ink/10 align-middle last:border-0", a.disabled && "bg-pink-soft/40")}>
                  <td className="px-4 py-3">
                    <span className="flex flex-wrap items-center gap-2 font-black">
                      {a.name}
                      {self && <Badge tone="ink" className="!px-2 !text-xs">你</Badge>}
                      {a.isSuperAdmin && <Badge tone="yellow" className="!px-2 !text-xs">系統管理員</Badge>}
                      {a.disabled && <Badge tone="pink" className="!px-2 !text-xs">已停用</Badge>}
                    </span>
                    <span className="block text-sm font-semibold text-ink-soft">{a.email}</span>
                  </td>
                  <td className="px-4 py-3 text-right font-display tabular-nums">{a.events}</td>
                  <td className="px-4 py-3 font-display tabular-nums text-ink-soft">{fmtDay(a.createdAt)}</td>
                  <td className="px-4 py-3">
                    {self || a.isSuperAdmin ? (
                      <span className="block text-right text-xs font-semibold text-ink-soft">{self ? "到「我的帳號」變更密碼" : "—"}</span>
                    ) : (
                      <div className="flex flex-wrap items-start justify-end gap-2">
                        {!a.disabled && <ResetLinkButton action={resetLinkAction.bind(null, a.id)} />}
                        {a.disabled ? (
                          <ConfirmButton action={setAccountDisabledAction.bind(null, a.id, false)} label="啟用" confirm={`確定重新啟用 ${a.name}？對方可以用原本的密碼登入。`} />
                        ) : (
                          <ConfirmButton
                            action={setAccountDisabledAction.bind(null, a.id, true)}
                            label="停用"
                            tone="pink"
                            confirm={`確定停用 ${a.name}？對方會立即被登出，且無法再登入。`}
                          />
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
