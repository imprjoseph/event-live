import { NextRequest } from "next/server";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { safeEqual } from "@/lib/crypto";
import { clientIp, err, handle, ok, readJson } from "@/lib/http";
import { rateLimit } from "@/lib/ratelimit";
import { mapRegistrationRows } from "@/lib/registration-import";
import { getEventById, invalidateEventCache } from "@/server/events";
import { upsertRegistrations } from "@/server/registrations";

const bodySchema = z.object({
  headers: z.array(z.string().max(200)).min(1).max(100),
  rows: z.array(z.array(z.string().max(500)).max(100)).max(300),
  /** 第一筆資料在試算表上的列號（用於錯誤訊息） */
  firstRow: z.number().int().min(2).max(1_000_000).optional(),
});

/**
 * 報名資料同步（Google 試算表 Apps Script 呼叫）：
 * POST /api/hooks/registrations/{活動ID}，Authorization: Bearer {報名同步金鑰}
 * body: { headers: 標題列, rows: 資料列[], firstRow? }，每次最多 300 列
 */
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/hooks/registrations/[id]">) => {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw err.notFound();
  const ip = await clientIp();
  await rateLimit(`reghook:${id}`, 120, 60);
  const event = await getEventById(id);
  const auth = req.headers.get("authorization") ?? "";
  if (!event || !event.regToken || !safeEqual(auth, `Bearer ${event.regToken}`)) {
    await rateLimit(`reghook:bad:${ip}`, 20, 600);
    throw err.auth("同步金鑰不正確，請到後台「報名名單」重新複製程式碼");
  }
  if (!event.modules.reg) throw err.bad("此活動未開啟「報名名單與會前提醒」模組", "reg_disabled");

  const body = bodySchema.parse(await readJson(req));
  const r = mapRegistrationRows(event.checkinFields, body.headers, body.rows, body.firstRow ?? 2);
  if (r.missing.length) throw err.bad(`試算表找不到欄位：${r.missing.join("、")}。請確認標題列名稱`, "missing_columns");
  const res = await upsertRegistrations(event, r.rows, "sheet");
  invalidateEventCache(event.code);
  await audit(event.id, { type: "system", id: null, name: "Google 試算表" }, "reg.sync", { ...res, errors: r.errors.length }, ip);
  return ok({ ...res, errors: r.errors.slice(0, 50), mapped: r.mapped });
});
