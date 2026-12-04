import { NextRequest } from "next/server";
import { audit } from "@/lib/audit";
import { requireEventRole } from "@/lib/auth";
import { csvResponse, toCsv } from "@/lib/csv";
import { clientIp, err, handle } from "@/lib/http";
import { boothSummary, effectiveGoal, listBooths } from "@/server/booths";
import { getEventById } from "@/server/events";

/** 匯出各攤參觀人數（不含個資） */
export const GET = handle(async (_req: NextRequest, ctx: RouteContext<"/api/admin/events/[id]/booths.csv">) => {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw err.notFound();
  const { admin } = await requireEventRole(id, "host");
  const event = await getEventById(id);
  if (!event) throw err.notFound();
  const list = await listBooths(event.id);
  const goal = effectiveGoal(event.stampGoal, list.length);
  const s = await boothSummary(event.id, goal);
  const meta = new Map(list.map((b) => [b.id, b]));
  const pct = (n: number) => (s.checkins ? `${((n / s.checkins) * 100).toFixed(1)}%` : "");

  const rows: (string | number)[][] = [
    ["排名", "攤位", "說明", "集章方式", "參觀人數", "佔簽到人數"],
    ...s.booths.map((b, i) => [
      i + 1,
      b.name,
      meta.get(b.id)?.description ?? "",
      meta.get(b.id)?.verifyMode === "code" ? "掃碼+驗證碼" : "掃碼即集章",
      b.visits,
      pct(b.visits),
    ]),
    [],
    ["統計項目", "數值"],
    ["活動", event.name],
    ["簽到人數", s.checkins],
    ["攤位數", list.length],
    ["總參觀人次", s.totalStamps],
    ["參與集章人數", s.visitors],
    [`集滿 ${goal} 章人數`, s.completed],
    ["匯出時間", new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei" })],
  ];
  await audit(event.id, { type: "admin", id: admin.id, name: admin.name }, "booth.export_csv", { booths: list.length }, await clientIp());
  const date = new Date().toISOString().slice(0, 10);
  return csvResponse(`${event.code}-攤位參觀統計-${date}.csv`, toCsv(rows));
});
