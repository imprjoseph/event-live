import { NextRequest } from "next/server";
import { audit } from "@/lib/audit";
import { requireEventRole } from "@/lib/auth";
import { csvResponse, toCsv } from "@/lib/csv";
import { clientIp, err, handle } from "@/lib/http";
import { getEventById } from "@/server/events";
import { KIND_LABEL, RATING_MAX, getTally, listPolls, pollStatus } from "@/server/polls";

const STATUS = { draft: "準備中", open: "投票中", closed: "已截止" } as const;
const tw = (d: Date | null | undefined) => (d ? d.toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false }) : "");

/** 匯出投票結果（只有各選項票數，不含投票者身分） */
export const GET = handle(async (_req: NextRequest, ctx: RouteContext<"/api/admin/events/[id]/polls.csv">) => {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw err.notFound();
  const { admin } = await requireEventRole(id, "host");
  const event = await getEventById(id);
  if (!event) throw err.notFound();
  const list = await listPolls(event.id);
  const rows: (string | number)[][] = [["題目", "題型", "狀態", "開始時間", "截止時間", "投票人數", "選項", "票數", "百分比"]];
  for (const p of list) {
    const t = await getTally(p);
    const head = [p.title, KIND_LABEL[p.kind], STATUS[pollStatus(p)], tw(p.openedAt), tw(p.closesAt), t.total];
    const pct = (n: number) => (t.total ? `${Math.round((n / t.total) * 1000) / 10}%` : "0%");
    if (p.kind === "rating") {
      for (let s = RATING_MAX; s >= 1; s--) rows.push([...head, `${s} 分`, t.ratings[s - 1] ?? 0, pct(t.ratings[s - 1] ?? 0)]);
      rows.push([...head, "平均分數", t.avg ?? "", ""]);
    } else {
      for (const o of p.options) rows.push([...head, `${o.emoji ? `${o.emoji} ` : ""}${o.label}`, t.counts[o.id] ?? 0, pct(t.counts[o.id] ?? 0)]);
    }
  }
  rows.push([], ["活動", event.name], ["匯出時間", tw(new Date())], ["匯出者", admin.name]);
  await audit(event.id, { type: "admin", id: admin.id, name: admin.name }, "poll.export_csv", { polls: list.length }, await clientIp());
  return csvResponse(`${event.code}-投票結果-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows));
});
