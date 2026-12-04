import { NextRequest } from "next/server";
import { audit } from "@/lib/audit";
import { requireEventRole } from "@/lib/auth";
import { fmtSeq } from "@/lib/seq";
import { csvResponse, toCsv } from "@/lib/csv";
import { clientIp, err, handle } from "@/lib/http";
import { ANIMATION_LABEL, POOL_LABEL, drawsForEvent, listPrizes, resultsForEvent } from "@/server/draw";
import { getEventById } from "@/server/events";

const STATUS = { won: "得主", backup: "備取", revoked: "已取消" } as const;
const tw = (d: Date | null | undefined) => (d ? d.toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false }) : "");

/**
 * 匯出抽獎報表（含得主姓名與識別欄位，屬個資；限 admin 以上並寫入稽核）。
 * 包含兩段：得獎名單、每次抽獎的稽核紀錄（時間、操作者、資格人數、資格名單雜湊）。
 */
export const GET = handle(async (_req: NextRequest, ctx: RouteContext<"/api/admin/events/[id]/draw.csv">) => {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw err.notFound();
  const { admin } = await requireEventRole(id, "admin");
  const event = await getEventById(id);
  if (!event) throw err.notFound();
  const [prizeList, results, drawList] = await Promise.all([listPrizes(event.id), resultsForEvent(event.id), drawsForEvent(event.id)]);
  const prizeById = new Map(prizeList.map((p) => [p.id, p]));
  const fieldKeys = event.checkinFields.map((f) => f.key);
  const fieldLabels = event.checkinFields.map((f) => f.label);

  const sorted = results
    .slice()
    .sort(
      (a, b) =>
        (prizeById.get(a.prizeId)?.sort ?? 0) - (prizeById.get(b.prizeId)?.sort ?? 0) ||
        a.createdAt.getTime() - b.createdAt.getTime() ||
        a.rank - b.rank,
    );

  const rows: (string | number)[][] = [
    ["獎項", "狀態", "順位", "報到序號", "大螢幕暱稱", ...fieldLabels, "抽出時間", "遞補時間", "領獎時間", "發放人員", "取消原因"],
    ...sorted.map((r) => [
      prizeById.get(r.prizeId)?.name ?? "",
      STATUS[r.status],
      r.rank,
      fmtSeq(r.seq),
      r.name,
      ...fieldKeys.map((k) => r.fields[k] ?? ""),
      tw(r.createdAt),
      tw(r.promotedAt),
      tw(r.claimedAt),
      r.claimedBy ?? "",
      r.revokeReason ?? "",
    ]),
    [],
    ["獎項設定", "名額", "已抽出", "已領取", "資格", "動畫", "可重複中獎"],
    ...prizeList.map((p) => [p.name, p.quantity, p.won, p.claimed, POOL_LABEL[p.pool], ANIMATION_LABEL[p.animation], p.allowRepeatWinner ? "是" : "否"]),
    [],
    ["抽獎稽核紀錄", "獎項", "操作者", "資格人數", "正取", "備取", "資格名單雜湊 (SHA-256)", "抽獎編號"],
    ...drawList
      .slice()
      .reverse()
      .map((d) => [tw(d.createdAt), prizeById.get(d.prizeId)?.name ?? "", d.operatorName, d.poolSize, d.winnerCount, d.backupCount, d.poolHash, d.id]),
    [],
    ["活動", event.name],
    ["匯出時間", tw(new Date())],
    ["匯出者", admin.name],
  ];
  await audit(event.id, { type: "admin", id: admin.id, name: admin.name }, "draw.export_csv", { rows: results.length }, await clientIp());
  const date = new Date().toISOString().slice(0, 10);
  return csvResponse(`${event.code}-抽獎報表-${date}.csv`, toCsv(rows));
});
