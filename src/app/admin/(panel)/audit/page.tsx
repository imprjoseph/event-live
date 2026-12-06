import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AuditTable } from "@/components/admin/audit-table";
import { requireAdminPage } from "@/lib/auth";
import { decodeCursor } from "@/lib/audit-format";
import { listAudit, type ActorType } from "@/server/audit-log";

export const metadata: Metadata = { title: "系統紀錄" };

const ACTORS = ["admin", "staff", "participant", "system"] as const;

/** 不屬於任何活動的紀錄（後台登入、帳號停用與密碼重設），只給系統管理員 */
export default async function SystemAuditPage({ searchParams }: PageProps<"/admin/audit">) {
  const admin = await requireAdminPage();
  if (!admin.isSuperAdmin) notFound();
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const a = one(sp.a);
  const actor = (ACTORS as readonly string[]).includes(a ?? "") ? (a as ActorType) : null;
  const cursor = decodeCursor(one(sp.before));
  const { rows, hasMore } = await listAudit(null, { actor, cursor, limit: 50 });

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin" className="font-bold text-ink-soft hover:text-ink">
          ← 回活動列表
        </Link>
        <h1 className="mt-3 text-3xl font-black">
          🔐 系統<span className="highlight">紀錄</span>
        </h1>
        <p className="mt-1 font-semibold text-ink-soft">後台登入、帳號停用／啟用與密碼變更的紀錄。各活動內的操作（含成員邀請與角色調整）請到該活動的「操作紀錄」查看。</p>
      </div>
      <AuditTable basePath="/admin/audit" rows={rows} names={new Map()} hasMore={hasMore} category="all" actor={actor} categories={["all"]} paged={!!cursor} />
    </div>
  );
}
