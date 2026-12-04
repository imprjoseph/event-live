import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import QRCode from "qrcode";
import { getDb } from "@/db";
import { events, registrations } from "@/db/schema";
import { err, handle } from "@/lib/http";
import { baseUrl } from "@/lib/url";
import { parseTicketCode, ticketPath } from "@/server/registrations";

/**
 * 個人報到 QR 圖片（PNG，給 Email 用；Gmail 等信箱不顯示 SVG 與內嵌圖片）。
 * 只接受簽章正確且存在的票券，QR 內容是本站的票券網址：來賓自己掃會打開票券頁，報到台掃描則讀出代碼。
 */
export const GET = handle(async (_req: NextRequest, ctx: RouteContext<"/api/t/[ticket]">) => {
  const { ticket } = await ctx.params;
  const regId = parseTicketCode(ticket.replace(/\.png$/, ""));
  if (!regId) throw err.notFound();
  const db = await getDb();
  const [row] = await db
    .select({ code: events.code })
    .from(registrations)
    .innerJoin(events, eq(events.id, registrations.eventId))
    .where(eq(registrations.id, regId))
    .limit(1);
  if (!row) throw err.notFound();
  const png = await QRCode.toBuffer(`${await baseUrl()}${ticketPath(row.code, regId)}`, {
    errorCorrectionLevel: "M",
    margin: 2,
    width: 480,
    color: { dark: "#2b2140", light: "#ffffff" },
  });
  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400" },
  });
});
