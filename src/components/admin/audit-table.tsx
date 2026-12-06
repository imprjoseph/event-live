import Link from "next/link";
import { cx } from "@/components/ui";
import {
  ACTOR_LABEL,
  AUDIT_CATEGORIES,
  actionLabel,
  describeAudit,
  encodeCursor,
  maskIp,
  type AuditCategory,
  type AuditNames,
} from "@/lib/audit-format";
import { fmtDateTime } from "@/lib/tz";
import type { ActorType, AuditRow } from "@/server/audit-log";

const ACTOR_TONE: Record<ActorType, string> = {
  admin: "bg-grape text-white",
  staff: "bg-sky text-white",
  participant: "bg-yellow",
  system: "bg-white",
};

function tone(action: string) {
  if (/(delete|reset|revoke|remove|disable|anonymize|login_failed)/.test(action) && action !== "account.password_reset") return "bg-pink-soft";
  if (action.endsWith(".export_csv")) return "bg-yellow-soft";
  return "";
}

/** 操作紀錄表（活動層級與系統層級共用）：分類／身分篩選以網址參數表示，可直接分享或重新整理 */
export function AuditTable({
  basePath,
  rows,
  names,
  hasMore,
  category,
  actor,
  categories = Object.keys(AUDIT_CATEGORIES) as AuditCategory[],
  paged,
}: {
  basePath: string;
  rows: AuditRow[];
  names: AuditNames;
  hasMore: boolean;
  category: AuditCategory;
  actor: ActorType | null;
  categories?: AuditCategory[];
  paged: boolean;
}) {
  const href = (p: { c?: AuditCategory; a?: ActorType | null; before?: string }) => {
    const s = new URLSearchParams();
    const c = p.c ?? category;
    const a = p.a === undefined ? actor : p.a;
    if (c !== "all") s.set("c", c);
    if (a) s.set("a", a);
    if (p.before) s.set("before", p.before);
    const q = s.toString();
    return q ? `${basePath}?${q}` : basePath;
  };
  const last = rows.at(-1);

  return (
    <div className="space-y-4">
      {categories.length > 1 && (
        <nav className="flex flex-wrap gap-2 text-sm font-bold" aria-label="分類">
          {categories.map((c) => (
            <Link
              key={c}
              href={href({ c })}
              aria-current={c === category ? "page" : undefined}
              className={cx("rounded-full border-2 border-ink px-3 py-1", c === category ? "bg-ink text-white" : "bg-white hover:bg-cream")}
            >
              {AUDIT_CATEGORIES[c].label}
            </Link>
          ))}
        </nav>
      )}
      <nav className="flex flex-wrap items-center gap-2 text-sm font-bold" aria-label="操作者">
        <span className="text-ink-soft">操作者：</span>
        {([null, "admin", "staff", "participant", "system"] as const).map((a) => (
          <Link
            key={a ?? "all"}
            href={href({ a })}
            aria-current={a === actor ? "page" : undefined}
            className={cx("rounded-full border-2 px-3 py-0.5", a === actor ? "border-ink bg-ink text-white" : "border-ink/20 bg-white hover:border-ink")}
          >
            {a ? ACTOR_LABEL[a] : "全部"}
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <p className="sticker p-10 text-center font-bold text-ink-soft">{paged ? "沒有更早的紀錄了" : "目前沒有符合條件的紀錄"}</p>
      ) : (
        <div className="sticker overflow-x-auto p-0">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b-[2.5px] border-ink bg-cream text-xs font-black uppercase tracking-wide text-ink-soft">
              <tr>
                <th className="px-4 py-3">時間</th>
                <th className="px-4 py-3">操作者</th>
                <th className="px-4 py-3">動作</th>
                <th className="px-4 py-3">內容</th>
                <th className="px-4 py-3">來源 IP</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={cx("border-b border-ink/10 align-top last:border-0", tone(r.action))}>
                  <td className="whitespace-nowrap px-4 py-2.5 font-display tabular-nums text-ink-soft">{fmtDateTime(r.createdAt)}</td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    <span className={cx("mr-2 rounded-full border-2 border-ink px-2 py-px text-xs font-black", ACTOR_TONE[r.actorType])}>{ACTOR_LABEL[r.actorType]}</span>
                    <span className="font-bold">{r.actorName ?? ""}</span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 font-black">{actionLabel(r.action)}</td>
                  <td className="px-4 py-2.5 font-semibold text-ink-soft">{describeAudit(r.action, r.detail, names)}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 font-display text-xs text-ink-soft">{maskIp(r.ip)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm font-bold">
        {paged ? (
          <Link href={href({})} className="text-ink-soft underline hover:text-ink">
            ← 回到最新
          </Link>
        ) : (
          <span />
        )}
        {hasMore && last && (
          <Link href={href({ before: encodeCursor(last.createdAt, last.id) })} className="btn bg-white !min-h-10 !px-4 !text-sm">
            更早的紀錄 →
          </Link>
        )}
      </div>
    </div>
  );
}
