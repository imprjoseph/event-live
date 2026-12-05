import { NextRequest } from "next/server";
import { audit } from "@/lib/audit";
import { requireEventRole } from "@/lib/auth";
import { csvResponse, toCsv } from "@/lib/csv";
import { clientIp, err, handle } from "@/lib/http";
import { getEventById } from "@/server/events";
import { getBoard } from "@/server/quiz";

const tw = (d: Date) => d.toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false });

/** 匯出問答排行榜（暱稱與報到序號，供頒獎核對；不含其他簽到資料） */
export const GET = handle(async (_req: NextRequest, ctx: RouteContext<"/api/admin/events/[id]/quiz.csv">) => {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw err.notFound();
  const { admin } = await requireEventRole(id, "host");
  const event = await getEventById(id);
  if (!event) throw err.notFound();
  const board = await getBoard(event.id);
  const rows: (string | number)[][] = [["名次", "暱稱", "報到序號", "總分", "答對題數", "答對總耗時（秒）"]];
  for (const r of board.rows) rows.push([r.rank, r.name, r.seq ?? "", r.score, r.correct, Math.round(r.timeMs / 100) / 10]);
  rows.push([], ["活動", event.name], ["已公布題數", board.revealed], ["匯出時間", tw(new Date())], ["匯出者", admin.name]);
  await audit(event.id, { type: "admin", id: admin.id, name: admin.name }, "quiz.export_csv", { players: board.rows.length }, await clientIp());
  return csvResponse(`${event.code}-問答排行榜-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows));
});
