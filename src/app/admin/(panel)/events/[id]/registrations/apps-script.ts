/** 產生貼到 Google 試算表「擴充功能 → Apps Script」的程式碼 */
export function appsScript(url: string, token: string) {
  return `// HiLive 報名資料同步（貼到 Google 試算表的「擴充功能 → Apps Script」）
// ⚠️ 這段程式含有同步金鑰，請勿分享給他人；外洩時到 HiLive 後台重新產生。
const HILIVE_URL = ${JSON.stringify(url)};
const HILIVE_TOKEN = ${JSON.stringify(token)};
const SHEET_NAME = ""; // 留空＝第一個工作表；表單回應通常是「表單回應 1」

function onOpen() {
  SpreadsheetApp.getUi().createMenu("HiLive").addItem("同步全部報名資料", "syncAll").addToUi();
}

function sheet_() {
  const ss = SpreadsheetApp.getActive();
  return SHEET_NAME ? ss.getSheetByName(SHEET_NAME) : ss.getSheets()[0];
}

function clean_(row) {
  return row.slice(0, 100).map(function (v) { return String(v).slice(0, 500); });
}

/** 同步整張表（可重複執行，不會重複建立；也可設定每小時自動執行） */
function syncAll() {
  const values = sheet_().getDataRange().getDisplayValues();
  if (values.length < 2) return;
  const headers = clean_(values[0]);
  let inserted = 0, updated = 0, errors = [];
  for (let i = 1; i < values.length; i += 100) {
    const r = post_(headers, values.slice(i, i + 100).map(clean_), i + 1);
    inserted += r.inserted; updated += r.updated; errors = errors.concat(r.errors || []);
  }
  const msg = "同步完成：新增 " + inserted + " 筆、更新 " + updated + " 筆" +
    (errors.length ? "\\n未匯入：\\n" + errors.slice(0, 15).map(function (e) { return "第 " + e.row + " 列：" + e.reason; }).join("\\n") : "");
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { console.log(msg); }
}

/** Google 表單送出時自動同步該列（觸發條件：試算表 → 提交表單時） */
function onFormSubmit(e) {
  const sh = e && e.range ? e.range.getSheet() : sheet_();
  const last = sh.getLastColumn();
  const headers = clean_(sh.getRange(1, 1, 1, last).getDisplayValues()[0]);
  const row = e && e.range ? e.range.getRow() : sh.getLastRow();
  post_(headers, sh.getRange(row, 1, 1, last).getDisplayValues().map(clean_), row);
}

function post_(headers, rows, firstRow) {
  const res = UrlFetchApp.fetch(HILIVE_URL, {
    method: "post",
    contentType: "application/json",
    headers: { Authorization: "Bearer " + HILIVE_TOKEN },
    payload: JSON.stringify({ headers: headers, rows: rows, firstRow: firstRow }),
    muteHttpExceptions: true,
  });
  let body = {};
  try { body = JSON.parse(res.getContentText()); } catch (e) {}
  if (res.getResponseCode() !== 200 || !body.ok) {
    throw new Error("HiLive 同步失敗：" + ((body.error && body.error.message) || ("HTTP " + res.getResponseCode())));
  }
  return body.data;
}
`;
}
