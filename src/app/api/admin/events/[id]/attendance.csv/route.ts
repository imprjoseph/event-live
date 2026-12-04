import { NextRequest } from "next/server";
import { audit } from "@/lib/audit";
import { requireEventRole } from "@/lib/auth";
import { fmtSeq } from "@/lib/seq";
import { csvResponse, toCsv } from "@/lib/csv";
import { clientIp, err, handle } from "@/lib/http";
import { getEventById } from "@/server/events";
import { SELF_CHECKIN, attendanceRows, onsiteStats } from "@/server/onsite";

const tw = (d: Date | null | undefined) => (d ? d.toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false }) : "");

/** 匯出出席名單（含簽到欄位，屬個資；限 admin 以上並寫入稽核） */
export const GET = handle(async (_req: NextRequest, ctx: RouteContext<"/api/admin/events/[id]/attendance.csv">) => {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw err.notFound();
  const { admin } = await requireEventRole(id, "admin");
  const event = await getEventById(id);
  if (!event) throw err.notFound();
  const [rows, stats] = await Promise.all([attendanceRows(event.id), onsiteStats(event.id)]);

  const out: (string | number)[][] = [
    ["報到序號", ...event.checkinFields.map((f) => f.label), "顯示名稱", "出席狀態", "報到方式", "現場報到時間", "線上簽到時間"],
    ...rows.map((r) => [
      fmtSeq(r.seq),
      ...event.checkinFields.map((f) => r.fields[f.key] ?? ""),
      r.displayName,
      r.verifiedAt ? "已到場" : "未到場",
      !r.verifiedAt ? "" : r.verifiedBy === SELF_CHECKIN ? "自助報到" : `櫃台（${r.verifiedBy ?? ""}）`,
      tw(r.verifiedAt),
      tw(r.checkedInAt),
    ]),
    [],
    ["統計項目", "數值"],
    ["活動", event.name],
    ["簽到人數", stats.registered],
    ["現場報到人數", stats.verified],
    ["　自助報到", stats.self],
    ["　櫃台報到", stats.staff],
    ["未到場", stats.absent],
    ["出席率", stats.registered ? `${((stats.verified / stats.registered) * 100).toFixed(1)}%` : ""],
    ["匯出時間", tw(new Date())],
  ];
  await audit(event.id, { type: "admin", id: admin.id, name: admin.name }, "onsite.export_csv", { rows: rows.length }, await clientIp());
  const date = new Date().toISOString().slice(0, 10);
  return csvResponse(`${event.code}-出席名單-${date}.csv`, toCsv(out));
});
