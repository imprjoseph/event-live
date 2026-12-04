/** 對 DATABASE_URL 指定的 Postgres（例如 Supabase）套用 migration。PGlite 會在啟動時自動套用，不需執行此指令。 */
import { config } from "dotenv";
config({ path: ".env.local" });
config();

import path from "node:path";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.log("未設定 DATABASE_URL：使用內建 PGlite，啟動時會自動 migrate。");
    return;
  }
  // migration 請使用 direct / session 連線（非 transaction pooler）
  const client = postgres(process.env.DATABASE_MIGRATE_URL ?? url, { max: 1 });
  await migrate(drizzle(client), { migrationsFolder: path.join(process.cwd(), "drizzle") });
  await client.end();
  console.log("✓ migration 完成");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
