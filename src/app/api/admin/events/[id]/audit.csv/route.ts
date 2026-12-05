import { NextRequest } from "next/server";
import { audit } from "@/lib/audit";
import { ACTOR_LABEL, AUDIT_CATEGORIES, actionLabel, describeAudit, isAuditCategory, maskIp } from "@/lib/audit-format";
import { requireEventRole } from "@/lib/auth";
import { csvResponse, toCsv } from "@/lib/csv";
import { clientIp, err, handle } from "@/lib/http";
import { rateLimit } from "@/lib/ratelimit";
import { fmtDateTime } from "@/lib/tz";
import { auditNames, listAudit, type ActorType } from "@/server/audit-log";
import { getEventById } from "@/server/events";

const MAX_ROWS = 5000;
const ACTORS = ["admin", "staff", "participant", "system"] as const;

/** 匯出操作紀錄（最近 5000 筆，可依分類／操作者篩選）。需活動 admin，匯出本身也會記錄 */
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/admin/events/[id]/audit.csv">) => {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw err.notFound();
  const { admin } = await requireEventRole(id, "admin");
  const event = await getEventById(id);
  if (!event) throw err.notFound();
  await rateLimit(`audit-csv:${admin.id}`, 10, 60);

  const c = req.nextUrl.searchParams.get("c");
  const a = req.nextUrl.searchParams.get("a");
  const category = isAuditCategory(c) ? c : "all";
  const actor = (ACTORS as readonly string[]).includes(a ?? "") ? (a as ActorType) : null;
  const { rows, hasMore } = await listAudit(event.id, { category, actor, limit: MAX_ROWS });
  const names = await auditNames(event.id, rows);

  const out: (string | number)[][] = [["時間", "操作者類型", "操作者", "動作", "內容", "來源 IP"]];
  for (const r of rows) {
    out.push([fmtDateTime(r.createdAt), ACTOR_LABEL[r.actorType], r.actorName ?? "", actionLabel(r.action), describeAudit(r.action, r.detail, names), maskIp(r.ip)]);
  }
  out.push(
    [],
    ["活動", event.name],
    ["分類", AUDIT_CATEGORIES[category].label],
    ["操作者", actor ? ACTOR_LABEL[actor] : "全部"],
    ["筆數", hasMore ? `${rows.length}（僅匯出最近 ${MAX_ROWS} 筆）` : rows.length],
    ["匯出時間", fmtDateTime(new Date())],
    ["匯出者", admin.name],
  );
  await audit(event.id, { type: "admin", id: admin.id, name: admin.name }, "audit.export_csv", { rows: rows.length, category, actor }, await clientIp());
  return csvResponse(`${event.code}-操作紀錄-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(out));
});
