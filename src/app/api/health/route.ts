import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import journal from "../../../../drizzle/meta/_journal.json";

export const dynamic = "force-dynamic";

const EXPECTED = journal.entries.length;

/**
 * 部署檢查用：確認伺服器能連到資料庫，且 migration 已套用到最新版本。
 * 只回傳 ok／outdated 等狀態，不透露連線字串、版本號或其他設定。
 */
export async function GET() {
  const t0 = Date.now();
  try {
    const db = await getDb();
    const res = await db.execute<{ n: number }>(sql`select count(*)::int as n from drizzle.__drizzle_migrations`);
    const rows = (Array.isArray(res) ? res : (res as unknown as { rows: { n: number }[] }).rows) as { n: number }[];
    const applied = Number(rows[0]?.n ?? 0);
    const schema = applied >= EXPECTED ? "ok" : "outdated";
    return NextResponse.json(
      { ok: schema === "ok", db: "ok", schema, ms: Date.now() - t0 },
      { status: schema === "ok" ? 200 : 503, headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    console.error("[health]", e);
    return NextResponse.json({ ok: false, db: "error", ms: Date.now() - t0 }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
