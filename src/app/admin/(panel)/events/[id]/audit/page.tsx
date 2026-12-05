import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AuditTable } from "@/components/admin/audit-table";
import { getEventRole, requireAdminPage, roleAtLeast } from "@/lib/auth";
import { decodeCursor, isAuditCategory } from "@/lib/audit-format";
import { auditNames, listAudit, type ActorType } from "@/server/audit-log";
import { getEventById } from "@/server/events";

export const metadata: Metadata = { title: "操作紀錄" };

const ACTORS = ["admin", "staff", "participant", "system"] as const;

export default async function AuditPage({ params, searchParams }: PageProps<"/admin/events/[id]/audit">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = await requireAdminPage();
  const role = await getEventRole(admin, id);
  // 操作紀錄含工作人員姓名與來源網段，只給活動管理者（admin 以上）
  if (!roleAtLeast(role, "admin")) notFound();
  const event = await getEventById(id);
  if (!event) notFound();

  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const c = one(sp.c);
  const a = one(sp.a);
  const category = isAuditCategory(c) ? c : "all";
  const actor = (ACTORS as readonly string[]).includes(a ?? "") ? (a as ActorType) : null;
  const cursor = decodeCursor(one(sp.before));

  const { rows, hasMore } = await listAudit(event.id, { category, actor, cursor, limit: 50 });
  const names = await auditNames(event.id, rows);
  const csv = new URLSearchParams();
  if (category !== "all") csv.set("c", category);
  if (actor) csv.set("a", actor);

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/admin/events/${event.id}`} className="font-bold text-ink-soft hover:text-ink">
          ← 回活動控制台
        </Link>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-black">
              🧾 操作<span className="highlight">紀錄</span>
            </h1>
            <p className="mt-1 font-semibold text-ink-soft">{event.name}</p>
          </div>
          <a href={`/api/admin/events/${event.id}/audit.csv${csv.size ? `?${csv}` : ""}`} className="btn bg-mint text-white">
            ⬇️ 匯出 CSV
          </a>
        </div>
        <p className="mt-3 rounded-2xl bg-sky-soft px-4 py-3 text-sm font-bold">
          後台的重要操作（出題、抽獎、取消資格、清除資料、匯出名單、修改設定等）都會記下時間、操作者與來源；後台沒有修改或刪除紀錄的功能。
          粉紅底是刪除、清除或取消類的操作，黃底是資料匯出。
        </p>
      </div>

      <AuditTable
        basePath={`/admin/events/${event.id}/audit`}
        rows={rows}
        names={names}
        hasMore={hasMore}
        category={category}
        actor={actor}
        paged={!!cursor}
      />
    </div>
  );
}
