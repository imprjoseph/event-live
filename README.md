# HiLive 活動即時互動平台

掃 QR Code 就能參加的活動互動平台，適用尾牙、春酒、家庭日、園遊會、論壇。參與者不用下載 App。

> 目前進度：**M0–M2 完成**，也就是「建立活動 → 掃碼簽到 → 大螢幕即時顯示」整條流程。投票、問答、集章、抽獎在後續里程碑開發。

## 快速開始

需要 Node.js 20 以上（建議 24）。不需要 Docker，也不需要任何雲端帳號。

```bash
npm install
npm run setup   # 產生 .env.local（含隨機密鑰與管理員密碼），並建立示範資料
npm run dev     # http://localhost:3000
```

- 管理員帳號與密碼：見 `.env.local` 裡的 `ADMIN_EMAIL` 與 `ADMIN_PASSWORD`
- 示範活動的手機入口：<http://localhost:3000/e/demo>
- 大螢幕：登入後台，進入活動，按「📺 開啟大螢幕」
- 用手機實測：執行 `npm run dev:lan`，手機連同一個 Wi-Fi 後，掃後台顯示的 QR Code

重建示範活動：先停掉 dev server，再執行 `npm run seed -- --reset`。內建 PGlite 只能被一個程序開啟。

## 常用指令

| 指令 | 說明 |
|---|---|
| `npm run dev` | 開發伺服器 |
| `npm run check` | 依序執行 lint、typecheck、單元測試、build |
| `npm test` | 單元測試（Vitest） |
| `npm run db:generate` | 修改 `src/db/schema.ts` 後產生 migration |
| `npm run db:migrate` | 對 `DATABASE_URL` 指定的資料庫套用 migration（PGlite 啟動時會自動套用） |

## 架構

```
手機（/e/{code}）  ──POST 簽到 / GET 狀態（每 3 秒，版本號沒變只回極小 JSON）──┐
                                                                                ▼
大螢幕（/screen/{code}?t=…） ◀── SSE 即時事件 ──  Next.js Route Handlers / Server Actions
後台（/admin） ── Server Actions（登入、建活動、切場景）──▶  Drizzle ORM ──▶ PGlite 或 Postgres
```

- **資料庫**：Drizzle ORM。未設定 `DATABASE_URL` 時使用內建 PGlite（嵌入式 Postgres，資料存在 `.data/`）；設定後連到 Postgres，例如 Supabase。兩邊用同一份 schema 和 migration。
- **即時推播**：單機部署時，伺服器在記憶體內轉發事件，透過 SSE 送到大螢幕與後台。多機部署（例如 Vercel）時，設定 `SUPABASE_URL` 和 `SUPABASE_SERVICE_ROLE_KEY`，事件會另外透過 Supabase Realtime Broadcast 發送。大螢幕斷線時會自動重連，並改為每 5 秒輪詢。
- **手機端**：狀態改用輪詢，因為長連線在大量手機下成本高，也容易超過免費方案的連線上限。頁面切到背景時暫停輪詢。

### 即時事件格式

```ts
{ type, v /* event_state 版本號 */, ts, payload }
// hello | scene.changed | checkin.created | event.updated | poll.tally | quiz.updated
// leaderboard.updated | stamp.awarded | draw.result | draw.revoked
```

### 主要 API

| 方法 | 路徑 | 說明 |
|---|---|---|
| POST | `/api/e/{code}/checkin` | 簽到。重複簽到時回傳既有身分 |
| POST | `/api/e/{code}/session` | cookie 遺失時，用 localStorage 備份的 token 恢復身分 |
| GET | `/api/e/{code}/state?v=` | 手機輪詢目前場景 |
| GET | `/api/screen/{code}/snapshot?t=` | 大螢幕的完整快照 |
| GET | `/api/screen/{code}/stream?t=` | 大螢幕與後台的 SSE 串流 |

錯誤格式統一為 `{ ok:false, error:{ code, message } }`。

## 安全設計

- **防重複簽到**：用「活動 ID + 識別欄位」計算 HMAC 雜湊，搭配資料庫唯一約束 `(event_id, identity_hash)`。比對時會先正規化大小寫、空白與全形字元。
- **參與者 token**：格式為 `id.HMAC(id:version)`，存在 httpOnly cookie，localStorage 另存一份備份。把 version 加 1，就能讓該參與者所有裝置上的 token 失效。
- **後台登入**：密碼用 bcrypt 雜湊。session token 只把 sha256 存進資料庫，cookie 設為 httpOnly。
- **角色權限**：每個活動分 owner、admin、host、staff 四種角色。切換場景至少要 host，修改設定至少要 admin。
- **QR Code 內容**：只放活動網址，不含任何個資。大螢幕連結帶唯讀金鑰，可在後台重新產生讓舊連結失效。
- **限流**：計數存在資料庫，所以多台伺服器之間也一致。簽到、登入、活動密碼錯誤都有各自的上限。
- **稽核紀錄**：登入、登入失敗、建立與修改活動、切換場景、身分恢復都會寫入 `audit_logs`。
- **輸入驗證**：所有輸入用 zod 驗證，request body 上限 64KB。

## 部署

### A. 單機（最簡單，例如 VPS 或公司內部主機）

```bash
npm ci && npm run build
APP_SECRET=… APP_URL=https://event.example.com npm start
```

可以直接使用內建 PGlite（請定期備份 `.data/`），也可以設定 `DATABASE_URL` 連到 Postgres。

### B. Vercel + Supabase（免費方案即可起步）

1. 建立 Supabase 專案，取得 Transaction pooler 連線字串（port 6543）填入 `DATABASE_URL`，Session 或 Direct 連線字串填入 `DATABASE_MIGRATE_URL`。
2. 在本機執行 `npm run db:migrate` 與 `npm run seed`。
3. 在 Vercel 設定環境變數 `APP_SECRET`、`DATABASE_URL`、`SUPABASE_URL`、`SUPABASE_SERVICE_ROLE_KEY`、`APP_URL`。

> 注意：Vercel Hobby 方案限非商業用途，企業活動請評估改用 Pro 或方案 A。Serverless 環境不適合長時間的 SSE 連線，所以多機部署時需要 Supabase Realtime。這部分的大螢幕前端訂閱會在後續里程碑補齊。

環境變數的完整說明見 [.env.example](.env.example)。

## 里程碑

- [x] M0 專案骨架、資料庫 schema、migration、測試
- [x] M1 管理員登入、建立與編輯活動、QR Code
- [x] M2 掃碼簽到、身分恢復、大螢幕簽到牆（即時）、主持人切換場景
- [ ] M3 即時投票（單選、多選、評分）與圖表
- [ ] M4 問答：倒數、計分、排行榜、CSV 匯入
- [ ] M5 攤位集章、工作人員端
- [ ] M6 抽獎：資格池、動畫、取消、重抽、備取、稽核、匯出
- [ ] M7 報表、操作紀錄頁、Supabase Realtime 前端訂閱、部署驗證
