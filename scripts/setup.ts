/**
 * 首次安裝：若沒有 .env.local，自動產生一份（含隨機 APP_SECRET 與管理員密碼）。
 * 產生的密碼只寫在 .env.local（已列入 .gitignore），不會出現在程式碼中。
 */
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";

const file = path.join(process.cwd(), ".env.local");
if (fs.existsSync(file)) {
  console.log("✓ .env.local 已存在，略過產生");
} else {
  const pw = randomBytes(9).toString("base64url");
  const content = [
    "# 本機開發設定（自動產生，請勿提交版控）",
    `APP_SECRET=${randomBytes(32).toString("base64url")}`,
    "ADMIN_EMAIL=admin@example.com",
    `ADMIN_PASSWORD=${pw}`,
    "ADMIN_NAME=活動管理員",
    "# DATABASE_URL=  # 留空使用內建 PGlite；正式環境填 Supabase Postgres 連線字串",
    "",
  ].join("\n");
  fs.writeFileSync(file, content, { mode: 0o600 });
  console.log("✓ 已產生 .env.local（管理員帳密請見該檔）");
}
