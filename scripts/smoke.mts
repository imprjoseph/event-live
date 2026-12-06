/**
 * 部署後煙霧測試：npm run smoke -- https://your-app.vercel.app [活動代碼]
 * 只送出未登入的 GET 請求，確認網站、資料庫、migration 與權限保護都正常，不會寫入任何資料。
 */
const [base0, code] = process.argv.slice(2);
if (!base0 || !/^https?:\/\//.test(base0)) {
  console.error("用法：npm run smoke -- https://your-app.vercel.app [活動代碼]");
  process.exit(2);
}
const base = base0.replace(/\/+$/, "");
const ZERO = "00000000-0000-4000-8000-000000000000";

type Check = { name: string; path: string; status: number | number[]; test?: (r: Response, body: string) => string | null };

const checks: Check[] = [
  {
    name: "首頁",
    path: "/",
    status: 200,
    test: (r) => (r.headers.get("x-content-type-options") === "nosniff" ? null : "缺少 X-Content-Type-Options 標頭"),
  },
  {
    name: "資料庫與 migration",
    path: "/api/health",
    status: 200,
    test: (_r, b) => {
      const j = JSON.parse(b) as { ok?: boolean; schema?: string };
      return j.ok ? null : `schema=${j.schema ?? "?"}（請執行 npm run db:migrate）`;
    },
  },
  { name: "後台需登入", path: "/admin", status: [302, 303, 307, 308] },
  { name: "管理 API 需登入", path: `/api/admin/events/${ZERO}/audit.csv`, status: 401 },
  { name: "排程端點需金鑰", path: "/api/cron/keepalive", status: 401 },
  { name: "資料保留排程需金鑰", path: "/api/cron/retention", status: 401 },
];
if (code) {
  checks.push(
    { name: `活動入口 /e/${code}`, path: `/e/${encodeURIComponent(code)}`, status: 200 },
    { name: "參加者 API 需身分", path: `/api/e/${encodeURIComponent(code)}/state`, status: 401 },
    { name: "大螢幕 API 需金鑰", path: `/api/screen/${encodeURIComponent(code)}/quiz?t=invalid`, status: 403 },
  );
}

let failed = 0;
for (const c of checks) {
  const t0 = Date.now();
  let msg: string | null = null;
  try {
    const r = await fetch(base + c.path, { redirect: "manual", headers: { "User-Agent": "event-live-smoke" }, signal: AbortSignal.timeout(20_000) });
    const body = await r.text();
    const want = Array.isArray(c.status) ? c.status : [c.status];
    if (!want.includes(r.status)) msg = `HTTP ${r.status}，預期 ${want.join("/")}`;
    else msg = c.test?.(r, body) ?? null;
  } catch (e) {
    msg = e instanceof Error ? e.message : String(e);
  }
  const ms = Date.now() - t0;
  if (msg) failed++;
  console.log(`${msg ? "✗" : "✓"} ${String(ms).padStart(5)} ms  ${c.name}${msg ? ` — ${msg}` : ""}`);
}
console.log(failed ? `\n${failed} 項失敗` : "\n全部通過");
process.exit(failed ? 1 : 0);
