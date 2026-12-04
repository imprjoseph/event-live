import "server-only";
import path from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;

type Holder = { promise?: Promise<DB> };
const g = globalThis as unknown as { __eventLiveDb?: Holder };
const holder: Holder = (g.__eventLiveDb ??= {});

/**
 * 取得資料庫連線。
 * - 有 DATABASE_URL：連線 Postgres（Supabase 請用 pooler 連線字串）
 * - 沒有：使用內建 PGlite（嵌入式 Postgres），資料存在 .data/pglite，並自動套用 migration
 */
export function getDb(): Promise<DB> {
  holder.promise ??= init().catch((err) => {
    holder.promise = undefined;
    throw err;
  });
  return holder.promise;
}

async function init(): Promise<DB> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { default: postgres } = await import("postgres");
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const client = postgres(url, {
      max: Number(process.env.DATABASE_POOL_MAX ?? 10),
      prepare: false, // Supabase transaction pooler 不支援 prepared statements
      // Supabase 連線池（Supavisor）遇到同一連線上管線化（pipelining）的多筆查詢時可能卡住，
      // 實測同時多筆請求會有查詢永遠不回應。每條連線一次只送一筆查詢以避免此問題。
      max_pipeline: 1,
      idle_timeout: 20,
    });
    return drizzle(client, { schema }) as unknown as DB;
  }

  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const dataDir = process.env.PGLITE_DIR ?? path.join(process.cwd(), ".data", "pglite");
  if (dataDir !== "memory") (await import("node:fs")).mkdirSync(path.dirname(dataDir), { recursive: true });
  const client = await PGlite.create(dataDir === "memory" ? undefined : dataDir);
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  return db as unknown as DB;
}

export { schema };
