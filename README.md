# HiLive 活動即時互動平台

掃 QR Code 就能參加的活動互動平台，適用尾牙、春酒、家庭日、園遊會、論壇。參與者不用下載 App。

> 目前進度：**M0–M2、M5、M6 完成**：建立活動 → 掃碼簽到 → 大螢幕即時顯示，攤位集章與各攤參觀統計，以及抽獎（三種動畫、現場報到、領獎管理、得獎報表）。投票、問答在後續里程碑開發。

## 快速開始

需要 Node.js 20 以上（建議 24）。不需要 Docker，也不需要任何雲端帳號。

```bash
npm install
npm run setup   # 產生 .env.local（含隨機密鑰與管理員密碼），並建立示範資料
npm run dev     # http://localhost:3000
```

- 管理員帳號與密碼：見 `.env.local` 裡的 `ADMIN_EMAIL` 與 `ADMIN_PASSWORD`
- 示範活動的手機入口：<http://localhost:3000/e/demo>（尾牙）、<http://localhost:3000/e/fair>（園遊會，含 8 個攤位與集章資料）、<http://localhost:3000/e/forum/onsite>（研討會現場報到）。兩個示範活動都已建立抽獎獎項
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
| POST | `/api/e/{code}/stamps` | 攤位集章 `{ booth, code? }`。同一攤重複送出回傳 `already:true` |
| POST | `/api/e/{code}/onsite` | 現場自助報到 `{ code }`（4 位數報到碼）。重複送出回傳 `already:true` |
| GET | `/api/admin/events/{id}/onsite-code` | 目前報到碼與報到人數（看板輪詢用，staff 以上） |
| GET | `/api/admin/events/{id}/attendance.csv` | 匯出出席名單（含個資，admin 以上） |
| GET | `/api/admin/events/{id}/booths.csv` | 匯出各攤參觀人數（需後台登入，host 以上） |
| POST | `/api/admin/events/{id}/desk` | 報到／領獎台：`scan`、`search`、`verify`、`claim`（staff 以上） |
| GET | `/api/admin/events/{id}/draw.csv` | 匯出得獎名單與抽獎稽核紀錄（含個資，admin 以上） |
| GET | `/api/screen/{code}/snapshot?t=` | 大螢幕的完整快照 |
| GET | `/api/screen/{code}/stream?t=` | 大螢幕與後台的 SSE 串流 |

錯誤格式統一為 `{ ok:false, error:{ code, message } }`。

## 攤位集章

- **開啟方式**：建立或編輯活動時勾選「開放攤位集章」（園遊會預設開啟；研討會顯示為「研討會設有展攤」；尾牙顯示為「設有遊戲攤位」）。
- **後台**：活動控制台 →「🎪 攤位集章」。可新增、編輯、刪除攤位，下載單一攤位 QR，或「列印攤位 QR」一次印出 A4 立牌（每頁 2 張）。
- **集章方式**：每攤可選「掃碼即集章」或「掃碼 + 4 碼驗證碼」（驗證碼由攤位人員口頭告知，不印在立牌上，可隨時重新產生）。
- **參觀數統計**：參觀人數＝在該攤集章的不重複人數。後台每 10 秒自動更新，可匯出 CSV（Excel 可直接開啟）。大螢幕「攤位人氣榜」即時顯示排名、總參觀人次與集滿人數。
- **完成門檻**：活動設定的「集滿幾章」；攤位數比門檻少時，以攤位數為準。
- **未簽到就掃攤位 QR**：會先導到簽到頁，簽到完成後自動回到該攤位。

## 活動模組

建立或編輯活動時可勾選要開啟的模組（依活動類型有預設值，可自行調整）：

| 模組 | 尾牙 | 研討會 | 園遊會 |
|---|---|---|---|
| 攤位集章 | 選用 | 選用（「設有展攤」） | ✓ |
| 現場自助報到 | 選用 | ✓ | 選用 |
| 抽獎 | ✓ | 選用 | ✓ |
| 報到／領獎台 | ✓ | ✓ | ✓ |
| 報名名單與會前提醒 | 選用 | ✓ | 選用 |
| 投票、問答 | 開發中 | 開發中 | — |

關閉的模組不會出現在手機首頁、大螢幕場景與後台，相關 API 也會拒絕請求。

## 簽到資料與報到序號

- **必填資料**（建立活動時選擇，之後不能改，用於防止重複簽到）：姓名＋員工編號、姓名＋手機、姓名＋Email，或只填暱稱。研討會預設「姓名＋手機」。
- **選填資料**：服務單位、職稱、Email，可勾選要不要收。研討會預設全收。
- 這些資料簽到時填一次，之後抽獎、領獎、出席名單與得獎報表都直接沿用，不必再填。
- **報到序號**：每位參加者簽到時配發，每場活動從 No.001 起連號、不跳號（同時湧入也不會重號，重複簽到不會消耗號碼）。序號會顯示在手機首頁、報到完成頁、通行 QR，抽獎大螢幕的得主卡片，以及報到台、出席名單與得獎報表；報到台也可以用序號搜尋。

## 現場自助報到

適合研討會：參加者到場後用手機掃會場 QR，輸入現場公布的 4 位數報到碼即完成報到，不必在櫃台排隊。

- **流程**：會場 QR 指向 `/e/{code}/onsite`。還沒簽到的人在同一頁填資料並輸入報到碼，一步完成；已經線上簽到的人只要輸入報到碼（4 碼輸入完自動送出）。
- **報到碼**：後台 →「📍 現場自助報到」。
  - **固定碼**：主持人口頭宣布或寫在看板上；若外流，按「重新產生」舊碼立即失效。
  - **動態碼**：每 60 秒更換，只顯示在大螢幕簽到牆與「報到碼看板」，拍照傳到場外最多 2 分鐘就失效，適合需要嚴格出席認證的場合（例如學分、時數）。
- **大螢幕**：開啟此模組後，簽到牆的 QR 自動改為報到頁，並顯示報到碼、現場報到人數與已簽到人數。
- **報到碼看板**：全螢幕頁面，放在入口平板或第二螢幕，顯示 QR、報到碼與倒數（需登入，staff 以上）。
- **列印**：A4 報到海報（只印 QR 與步驟，不印報到碼）。
- **出席名單**：CSV 含簽到欄位、是否到場、報到方式（自助／櫃台）與時間，以及出席率統計。
- **防弊**：QR 不含報到碼；同一人 10 分鐘內猜錯 6 次即鎖定（同一 IP 上限 60 次，會場 Wi-Fi 共用 IP 也不會誤鎖），達上限後即使輸入正確也不放行。報到時間只記第一次。
- 自助報到與「報到／領獎台」寫入同一個「現場報到」狀態，所以抽獎的「僅限現場報到者」兩種方式都算。
- 示範活動：<http://localhost:3000/e/forum/onsite>（`npm run seed` 建立，報到碼請到後台查看）。

## 報名名單與會前提醒

適合研討會：先從報名系統（Google 試算表／Google 表單）匯入名單，會前寄出含個人 QR 的提醒信，當天工作人員掃 QR 即完成報到。

- **後台**：活動控制台 →「📝 報名名單與會前提醒」（含個資，限 admin 以上）。
- **同步 Google 試算表**：後台提供已填好網址與金鑰的 Apps Script，貼到試算表的「擴充功能 → Apps Script」即可。
  - 試算表選單會出現「HiLive → 同步全部報名資料」，可重複執行。
  - 自動同步：觸發條件設 `onFormSubmit`（提交表單時），或 `syncAll`（時間驅動，每小時）。
  - 標題列會自動對應：「姓名／中文姓名」「手機／聯絡電話」「Email／電子郵件地址」「單位／公司」「職稱」等；「緊急聯絡人」欄位不會被誤用。手機 `+886 9xx` 會轉成 `09xx`。
  - 同一人（簽到必填欄位相同，例如姓名＋手機）重複報名只會有一筆，資料以最新為準。
  - API：`POST /api/hooks/registrations/{活動ID}`，`Authorization: Bearer {同步金鑰}`。金鑰外洩時在後台「重新產生」，舊的立即失效。
- **或上傳 CSV**（Excel 另存「CSV UTF-8」；Big5 也可）。
- **個人報到 QR**：`HL2.{報名ID}.{HMAC}`，不含個資，竄改無效。來賓在提醒信或個人報到頁 `/e/{code}/t/{QR}` 出示。
  - 工作人員在「報到／領獎台」掃描：自動建立參與者、配發序號、記錄現場報到。重複掃描不會重複建立。
  - 報到台搜尋也會找到「已報名、尚未簽到」的人，可直接核對報到。
  - 來賓也可以按「用這支手機參加活動互動」，不必再填資料；或照舊掃會場 QR 輸入報到碼。
  - 本人先用手機簽到的話，系統會用姓名＋手機自動對上報名資料（以本人填的為準，補上空白欄位）。
- **只允許報名者簽到**：勾選後，不在名單中的人無法簽到。
- **會前提醒信**：內容含活動時間、地點、附加訊息、個人 QR 與報到頁連結。
  - 自動寄送：活動前一天或前兩天，台灣時間早上 9:00（Vercel Cron 每天呼叫 `/api/cron/reminders`）。
  - 手動：「寄測試信」與「立即寄送」（每次最多 150 封，沒寄完再按一次）。
  - 不會重複寄：每封寄出前先在資料庫認領，多台伺服器或連按也只寄一次。收件地址錯誤的不再重試；暫時性錯誤 10 分鐘後的下一輪再試。名單中可以按「重寄」。
- **寄信帳號（Gmail，依序備援）**：在環境變數設定 `SMTP_1_USER`／`SMTP_1_PASS`、`SMTP_2_…`、`SMTP_3_…`（最多 5 組），先用第 1 組。
  - 某帳號達每日上限（Gmail 約 500 封／天）會暫停 24 小時並改用下一組；登入失敗暫停 1 小時；連線問題暫停 15 分鐘。後台顯示各帳號狀態。
  - 密碼請用 Gmail「應用程式密碼」，不是登入密碼：Google 帳戶 →「安全性」→ 開啟「兩步驟驗證」→ 搜尋「應用程式密碼」→ 建立（名稱例如 HiLive）→ 複製 16 碼。
  - 其他 SMTP 服務可另設 `SMTP_n_HOST`、`SMTP_n_PORT`。
- 示範活動：`npm run seed -- --reset-forum` 會建立 24 位報名者（16 位已簽到、8 位未到）。

## 抽獎

- **後台**：活動控制台 →「🎁 抽獎」。設定獎項（名稱、數量、表情符號、動畫、資格、是否允許重複中獎），每個獎項顯示目前符合資格的人數。
- **三種動畫**：摸彩箱、彩球機、拉霸機，每個獎項可各自選擇。按「上大螢幕」先顯示獎項，按「開始抽獎」後大螢幕播放約 5 秒動畫再揭曉。
- **資格池**：全部簽到者／僅限現場報到者（需開啟報到台）／集章達標者（需開啟攤位集章）。預設已中過獎的人不會再中。
- **公平與防弊**：由伺服器以 `crypto.randomInt` 抽出，前端只負責播放動畫。同一獎項用資料庫 advisory lock 串行化，同時按多次也不會超抽；`(prize_id, participant_id)` 唯一約束。每次抽獎記錄時間、操作者、資格人數與資格名單的 sha256 雜湊。
- **取消與遞補**：可取消某位得主（需填原因），再由第一順位備取遞補；已領獎者不能取消。
- **報到／領獎台**（iPad 或筆電）：參與者在手機「我的抽獎」頁出示通行 QR，工作人員用相機掃描完成現場報到或發放獎品，也可用姓名、員編、手機末 4 碼搜尋。同一份獎品只能發放一次。
  - 相機需要 HTTPS（或 localhost）。在區網用 http 開啟時相機無法使用，請改用搜尋。
  - 通行 QR 內容為 `HL1.{參與者ID}.{HMAC}`，不含個資，竄改後無法使用。
- **斷線處理**：手機每 3 秒輪詢並自動重試；大螢幕斷線時保留最後畫面並自動重連；所有寫入都在伺服器驗證並具冪等性。
- **得獎報表**：「下載得獎報表」產生 CSV，包含得主、備取、取消紀錄、領獎時間與每次抽獎的稽核資料。

## 安全設計

- **防重複簽到**：用「活動 ID + 識別欄位」計算 HMAC 雜湊，搭配資料庫唯一約束 `(event_id, identity_hash)`。比對時會先正規化大小寫、空白與全形字元。
- **參與者 token**：格式為 `id.HMAC(id:version)`，存在 httpOnly cookie，localStorage 另存一份備份。把 version 加 1，就能讓該參與者所有裝置上的 token 失效。
- **後台登入**：密碼用 bcrypt 雜湊。session token 只把 sha256 存進資料庫，cookie 設為 httpOnly。
- **角色權限**：每個活動分 owner、admin、host、staff 四種角色。切換場景至少要 host，修改設定至少要 admin。
- **QR Code 內容**：只放活動網址，不含任何個資。大螢幕連結帶唯讀金鑰，可在後台重新產生讓舊連結失效。
- **限流**：計數存在資料庫，所以多台伺服器之間也一致。簽到、登入、活動密碼錯誤都有各自的上限。
- **稽核紀錄**：登入、登入失敗、建立與修改活動、切換場景、身分恢復都會寫入 `audit_logs`。
- **輸入驗證**：所有輸入用 zod 驗證，request body 上限 64KB。
- **Supabase 公開 API 封鎖**：所有資料表啟用 RLS 且不開放 `anon`、`authenticated`，只有伺服器能存取。
- **防重複集章**：資料庫唯一約束 `(booth_id, participant_id)`；驗證碼輸錯 6 次後鎖 10 分鐘（鎖定期間輸入正確也不放行）。
- **報到碼**：先檢查猜錯次數再比對；動態碼由伺服器密鑰以 HMAC 衍生，前端與看板不持有密鑰。
- **抽獎**：伺服器端亂數、advisory lock、唯一約束、名單雜湊與操作者紀錄；取消需填原因並寫入稽核；匯出報表需 admin 並寫入稽核。
- **輪詢快取**：場景狀態快取 1 秒、參與者資料快取 15 秒，大部分手機輪詢不需查資料庫。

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
3. `npx vercel login` → `npx vercel link`，在 Vercel 設定 Production 環境變數：
   `APP_SECRET`（必須與本機相同，否則既有參加者的身分與通行 QR 會失效）、`DATABASE_URL`、`SUPABASE_URL`、`SUPABASE_SERVICE_ROLE_KEY`、`APP_URL`（正式網址）、`CRON_SECRET`（隨機字串）、`EVENT_TZ_OFFSET=+08:00`、`DATABASE_POOL_MAX=5`，以及寄信用的 `SMTP_1_USER`／`SMTP_1_PASS` 等。
4. `npx vercel deploy --prod`。`vercel.json` 已指定 Singapore（`sin1`）機房，與 Supabase 同區，查詢延遲最低。`.vercelignore` 會排除本機資料庫與密碼檔。

**多台伺服器的即時事件**：Vercel 會同時開多個 instance，記憶體事件匯流排無法跨機。偵測到 `VERCEL`（或設定 `REALTIME_OUTBOX=1`）時，`publish` 會寫入資料表 `realtime_outbox`，大螢幕的 SSE 每 0.7 秒讀取一次，並用 SSE `id` 續傳。每條連線約 4.5 分鐘主動重連一次，瀏覽器會帶 `Last-Event-ID`，不會漏訊息。

**Supabase 防休眠**：免費方案閒置 7 天會自動暫停。Vercel Cron 每 3 天呼叫 `/api/cron/keepalive` 查詢一次資料庫，並清除 1 天前的即時事件與限流紀錄。這個端點只接受帶 `Authorization: Bearer ${CRON_SECRET}` 的請求。

資料庫連線已關閉查詢管線化（`max_pipeline: 1`）：實測經 Supabase 連線池時，同一連線上的多筆管線化查詢可能永遠不回應。

本系統不使用 Supabase Data API。migration `0001_lockdown_public_api` 會對所有資料表啟用 RLS，並撤銷 `anon`、`authenticated` 角色的權限，避免有人用公開金鑰讀取資料（之後新增的資料表在各自的 migration 中做相同處理）。

> **Vercel Hobby（免費）方案限非商業用途**，正式商業活動請改用 Pro。免費方案每月約 100 萬次請求；手機每 3 秒輪詢一次，300 人參加 2 小時約 72 萬次，大型活動請先升級。

環境變數的完整說明見 [.env.example](.env.example)。

## 里程碑

- [x] M0 專案骨架、資料庫 schema、migration、測試
- [x] M1 管理員登入、建立與編輯活動、QR Code
- [x] M2 掃碼簽到、身分恢復、大螢幕簽到牆（即時）、主持人切換場景
- [ ] M3 即時投票（單選、多選、評分）與圖表
- [ ] M4 問答：倒數、計分、排行榜、CSV 匯入
- [x] M5 攤位集章、各攤參觀統計、CSV 匯出、大螢幕人氣榜（工作人員代為集章模式尚未開放）
- [x] M6 抽獎：資格池、三種動畫、取消、備取遞補、報到／領獎台、稽核、得獎報表
- [x] 現場自助報到：掃碼＋報到碼（固定／動態）、報到碼看板、報到海報、出席名單
- [ ] M7 報表、操作紀錄頁、Supabase Realtime 前端訂閱、部署驗證
