/**
 * 壓力測試：模擬大量手機同時簽到、輪詢、投票與搶答。
 *
 *   npm run loadtest -- setup                          建立臨時測試活動（代碼 loadtest-xxxxxx），印出代碼
 *   npm run loadtest -- run <網址> <代碼> [選項]        執行測試
 *   npm run loadtest -- teardown <代碼>                刪除測試活動（只接受 loadtest- 開頭的代碼）
 *
 * run 選項：--users 300  --checkin-rate 5（每秒簽到人數，模擬開場湧入）  --seconds 240（簽到完後的互動時間）  --out results.json
 *
 * 主持人的動作（切換場景、開始投票、出題、公布答案）由腳本直接寫入資料庫中「測試活動」的資料，
 * 因此需要 .env.local 的 DATABASE_URL 指向與網站相同的資料庫。只會動到 loadtest- 開頭的活動。
 */
import { config } from "dotenv";
config({ path: ".env.local" });
config();

import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import postgres from "postgres";
import { AVATARS } from "../src/lib/avatars";
import { POLL_MS, jitter } from "../src/lib/poll-interval";

const PREFIX = "loadtest-";
const [cmd, ...rest] = process.argv.slice(2);

function opt(name: string, def: string) {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 && rest[i + 1] ? rest[i + 1] : def;
}

function db() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("需要 DATABASE_URL（與受測網站相同的資料庫）");
  return postgres(url, { max: 2, prepare: false, onnotice: () => {} });
}

function assertTestCode(code: string | undefined): asserts code is string {
  if (!code || !code.startsWith(PREFIX)) throw new Error(`只接受 ${PREFIX} 開頭的測試活動代碼`);
}

/* ------------------------------ setup / teardown ------------------------------ */

async function setup() {
  const sql = db();
  const code = PREFIX + randomBytes(3).toString("hex");
  const fields = [
    { key: "name", label: "姓名", type: "text", required: true, identity: true },
    { key: "employeeId", label: "員工編號", type: "text", required: true, identity: true },
  ];
  const [ev] = await sql`
    insert into events (code, name, mode, checkin_fields, modules, screen_token, status, booths_enabled)
    values (${code}, '壓力測試（自動刪除）', 'gala', ${sql.json(fields)},
            ${sql.json({ poll: true, quiz: true, draw: false, desk: false })}, ${randomBytes(16).toString("hex")}, 'live', false)
    returning id`;
  await sql`insert into event_state (event_id, scene) values (${ev.id}, ${sql.json({ type: "idle" })})`;
  const [poll] = await sql`insert into polls (event_id, title, kind, status, result_mode) values (${ev.id}, '壓測：晚餐想吃什麼', 'single', 'draft', 'live') returning id`;
  for (const [i, label] of ["火鍋", "燒肉", "壽司", "披薩"].entries()) {
    await sql`insert into poll_options (poll_id, label, sort) values (${poll.id}, ${label}, ${i})`;
  }
  const options = ["a", "b", "c", "d"].map((id, i) => ({ id, label: ["台北", "台中", "台南", "高雄"][i] }));
  await sql`
    insert into quiz_questions (event_id, prompt, kind, options, correct, time_limit_sec, status, sort)
    values (${ev.id}, '壓測：台灣最高樓在哪個城市？', 'single', ${sql.json(options)}, ${sql.json(["a"])}, 20, 'draft', 0)`;
  await sql.end();
  console.log(code);
}

async function teardown(code: string | undefined) {
  assertTestCode(code);
  const sql = db();
  const r = await sql`delete from events where code = ${code} returning id`;
  await sql.end();
  console.log(r.length ? `✓ 已刪除 ${code}` : `找不到 ${code}`);
}

/* ------------------------------ 指標 ------------------------------ */

type Sample = { label: string; status: number; ms: number; t: number };
const samples: Sample[] = [];
/** 每個「端點 + 狀態碼」保留第一則錯誤訊息，方便判讀 */
const errorSamples = new Map<string, string>();
const t0 = Date.now();

async function call(base: string, label: string, path: string, token: string | null, body?: unknown) {
  const start = Date.now();
  let status = 0;
  let json: { ok?: boolean; data?: Record<string, unknown>; error?: { code?: string; message?: string } } | null = null;
  try {
    const res = await fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json", ...(token ? { "x-participant-token": token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    status = res.status;
    json = await res.json().catch(() => null);
  } catch {
    status = 0;
  }
  samples.push({ label, status, ms: Date.now() - start, t: start - t0 });
  const key = `${label} ${status}`;
  if ((status === 0 || status >= 400) && !errorSamples.has(key)) errorSamples.set(key, json?.error ? `${json.error.code}: ${json.error.message}` : status === 0 ? "逾時或連線失敗" : "");
  return { status, data: json?.data ?? null };
}

const pct = (sorted: number[], p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : 0);

function summarize(list: Sample[]) {
  const ms = list.map((s) => s.ms).sort((a, b) => a - b);
  const codes: Record<string, number> = {};
  for (const s of list) codes[s.status] = (codes[s.status] ?? 0) + 1;
  const ok = list.filter((s) => s.status >= 200 && s.status < 300).length;
  return { n: list.length, okRate: list.length ? ok / list.length : 0, p50: pct(ms, 50), p95: pct(ms, 95), p99: pct(ms, 99), max: ms.at(-1) ?? 0, codes };
}

/* ------------------------------ 模擬手機 ------------------------------ */

type Scene = { type: string; pollId?: string; questionId?: string };
const sceneSeen = new Map<number, number[]>(); // version → 各手機看到新版本的時間（相對 t0）

async function phone(base: string, code: string, token: string, stopAt: () => number) {
  let version = -1;
  let scene: Scene = { type: "idle" };
  const voted = new Set<string>();
  const answered = new Set<string>();
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  while (Date.now() < stopAt()) {
    if (scene.type === "poll") {
      // 投票頁：有開放中的投票時每 4 秒抓完整資料
      const r = await call(base, "GET polls", `/api/e/${code}/polls`, token);
      const open = (r.data?.polls as { id: string; status: string; options: { id: string }[]; myVote: unknown }[] | undefined)?.find((p) => p.status === "open");
      if (open && !open.myVote && !voted.has(open.id)) {
        voted.add(open.id);
        const pick = open.options[Math.floor(Math.random() * open.options.length)];
        setTimeout(() => void call(base, "POST vote", `/api/e/${code}/polls/${open.id}`, token, { optionIds: [pick.id] }), 1000 + Math.random() * 7000);
      }
    }
    const s = await call(base, "GET state", `/api/e/${code}/state?v=${version}`, token);
    if (s.data?.changed) {
      version = s.data.version as number;
      scene = (s.data.scene as Scene) ?? { type: "idle" };
      (sceneSeen.get(version) ?? sceneSeen.set(version, []).get(version)!).push(Date.now() - t0);
      if (scene.type === "quiz" || scene.type === "leaderboard") {
        const q = await call(base, "GET quiz", `/api/e/${code}/quiz`, token);
        const cur = q.data?.current as { id: string; status: string; opensAt: number | null; options: { id: string }[]; mine: unknown } | null | undefined;
        if (cur && (cur.status === "open" || cur.status === "ready") && !cur.mine && !answered.has(cur.id)) {
          answered.add(cur.id);
          const pick = cur.options[Math.floor(Math.random() * cur.options.length)];
          // 預備倒數中：等倒數結束（以伺服器時間換算）再開始想答案
          const wait = cur.opensAt ? Math.max(0, cur.opensAt - (q.data!.serverTime as number)) : 0;
          setTimeout(() => void call(base, "POST answer", `/api/e/${code}/quiz/${cur.id}`, token, { choice: [pick.id] }), wait + 800 + Math.random() * 9000);
        }
      }
    }
    const wait =
      scene.type === "poll" ? POLL_MS.poll.hot : scene.type === "quiz" || scene.type === "leaderboard" ? POLL_MS.quiz.hot : scene.type === "draw" ? POLL_MS.home.hot : POLL_MS.home.idle;
    await sleep(jitter(wait));
  }
}

/* ------------------------------ 主持人時間軸（直接寫入測試活動） ------------------------------ */

async function host(sql: postgres.Sql, eventId: string, mark: (name: string) => void, steadyStart: number, seconds: number) {
  const [{ id: pollId }] = await sql`select id from polls where event_id = ${eventId} limit 1`;
  const [{ id: questionId }] = await sql`select id from quiz_questions where event_id = ${eventId} limit 1`;
  const bump = async (scene: Scene, name: string) => {
    await sql`update event_state set scene = ${sql.json(scene)}, version = version + 1, updated_at = now() where event_id = ${eventId}`;
    mark(name);
  };
  const at = (sec: number) => new Promise((r) => setTimeout(r, Math.max(0, steadyStart + sec * 1000 - Date.now())));
  const scale = seconds / 240;
  await at(40 * scale);
  await sql`update polls set status = 'open', opened_at = now(), closes_at = now() + interval '40 seconds' where id = ${pollId}`;
  await bump({ type: "poll", pollId }, "開始投票");
  await at(85 * scale);
  await sql`update polls set status = 'closed', closes_at = now() where id = ${pollId}`;
  await bump({ type: "idle" }, "截止投票，回待機");
  await at(110 * scale);
  // 與後台相同：從待機畫面出題時先預備倒數 10 秒（READY_MS）
  await sql`update quiz_questions set status = 'open', opened_at = now() + interval '10 seconds', closes_at = now() + interval '30 seconds' where id = ${questionId}`;
  await bump({ type: "quiz", questionId }, "出題");
  await at(135 * scale);
  await sql`update quiz_questions set status = 'revealed', closes_at = least(closes_at, now()), opened_at = least(opened_at, now()) where id = ${questionId}`;
  await bump({ type: "leaderboard" }, "公布答案、排行榜");
  await at(170 * scale);
  await bump({ type: "idle" }, "回待機");
}

/* ------------------------------ run ------------------------------ */

async function run(baseRaw: string | undefined, code: string | undefined) {
  if (!baseRaw) throw new Error("請提供網址");
  assertTestCode(code);
  const base = baseRaw.replace(/\/$/, "");
  const users = Number(opt("users", "300"));
  const rate = Number(opt("checkin-rate", "5"));
  const seconds = Number(opt("seconds", "240"));
  const out = opt("out", "");
  const sql = db();
  const [ev] = await sql`select id from events where code = ${code}`;
  if (!ev) throw new Error(`找不到 ${code}，請先執行 setup`);
  const marks: { name: string; t: number; version: number }[] = [];
  const mark = async (name: string) => {
    const [{ version }] = await sql`select version from event_state where event_id = ${ev.id}`;
    marks.push({ name, t: Date.now() - t0, version });
    console.log(`  [${((Date.now() - t0) / 1000).toFixed(0)}s] 主持人：${name}`);
  };

  console.log(`▶ ${users} 支手機，簽到速度每秒 ${rate} 人，之後互動 ${seconds} 秒 → ${base}/e/${code}`);
  const tokens: string[] = [];
  const phones: Promise<void>[] = [];
  let stopAt = Infinity;

  // 第一階段：依速度陸續簽到，簽完立刻開始輪詢（像現場陸續入場）
  const checkins: Promise<void>[] = [];
  for (let i = 0; i < users; i++) {
    checkins.push(
      (async () => {
        await new Promise((r) => setTimeout(r, (i / rate) * 1000));
        const tag = `${Date.now().toString(36)}${i}`;
        const r = await call(base, "POST checkin", `/api/e/${code}/checkin`, null, {
          fields: { name: `壓測${i + 1}`, employeeId: `LT${tag}` },
          displayName: `壓測${i + 1}`,
          avatar: AVATARS[i % AVATARS.length],
        });
        const token = r.data?.token as string | undefined;
        if (!token) return;
        tokens.push(token);
        phones.push(phone(base, code, token, () => stopAt));
      })(),
    );
  }
  await Promise.all(checkins);
  const steadyStart = Date.now();
  stopAt = steadyStart + seconds * 1000;
  console.log(`  [${((steadyStart - t0) / 1000).toFixed(0)}s] 簽到完成：${tokens.length}/${users} 成功，開始互動階段`);
  await host(sql, ev.id, (n) => void mark(n), steadyStart, seconds);
  await new Promise((r) => setTimeout(r, Math.max(0, stopAt - Date.now())));
  await Promise.all(phones);
  await new Promise((r) => setTimeout(r, 11_000)); // 等待延遲送出的投票／作答
  await sql.end();

  // 報表
  const labels = [...new Set(samples.map((s) => s.label))];
  const byLabel = Object.fromEntries(labels.map((l) => [l, summarize(samples.filter((s) => s.label === l))]));
  const steady = samples.filter((s) => s.t >= steadyStart - t0);
  const durationSec = (Date.now() - t0) / 1000;
  const peak = (() => {
    const per: Record<number, number> = {};
    for (const s of samples) per[Math.floor(s.t / 1000)] = (per[Math.floor(s.t / 1000)] ?? 0) + 1;
    return Math.max(0, ...Object.values(per));
  })();
  // 主持人切換後，手機多久看到新畫面
  const propagation = marks.map((m) => {
    const seen = (sceneSeen.get(m.version) ?? []).map((t) => t - m.t).sort((a, b) => a - b);
    return { name: m.name, phones: seen.length, p50: pct(seen, 50), p95: pct(seen, 95), max: seen.at(-1) ?? 0 };
  });
  const timeline: { sec: number; n: number; p95: number; errors: number }[] = [];
  for (let s = 0; s < durationSec; s += 10) {
    const w = samples.filter((x) => x.t >= s * 1000 && x.t < (s + 10) * 1000);
    if (!w.length) continue;
    const ms = w.map((x) => x.ms).sort((a, b) => a - b);
    timeline.push({ sec: s, n: w.length, p95: pct(ms, 95), errors: w.filter((x) => x.status === 0 || x.status >= 500).length });
  }
  const result = {
    base,
    code,
    users,
    checkedIn: tokens.length,
    checkinRate: rate,
    seconds,
    totalRequests: samples.length,
    durationSec: Math.round(durationSec),
    peakRps: peak,
    steadyAvgRps: Math.round((steady.length / seconds) * 10) / 10,
    overall: summarize(samples),
    byLabel,
    propagation,
    errors: Object.fromEntries(errorSamples),
    timeline,
  };
  console.log("\n端點                 次數    成功率    p50    p95    p99    最大   狀態碼");
  for (const [l, s] of Object.entries(byLabel)) {
    console.log(
      `${l.padEnd(16)} ${String(s.n).padStart(7)} ${(s.okRate * 100).toFixed(1).padStart(8)}% ${String(s.p50).padStart(6)} ${String(s.p95).padStart(6)} ${String(s.p99).padStart(6)} ${String(s.max).padStart(6)}   ${JSON.stringify(s.codes)}`,
    );
  }
  console.log(`\n總請求 ${samples.length}，平均 ${result.steadyAvgRps} req/s（互動階段），尖峰 ${peak} req/s`);
  console.log("\n主持人切換 → 手機看到新畫面（毫秒）");
  for (const p of propagation) console.log(`  ${p.name.padEnd(12)} ${p.phones} 支  p50 ${p.p50}  p95 ${p.p95}  最慢 ${p.max}`);
  const quizMark = marks.find((m) => m.name === "出題");
  if (quizMark) {
    const seen = sceneSeen.get(quizMark.version) ?? [];
    console.log(`  出題後 10 秒預備倒數內看到題目：${seen.filter((t) => t - quizMark.t <= 10_000).length}/${seen.length} 支`);
  }
  if (errorSamples.size) {
    console.log("\n錯誤訊息（每種一則）");
    for (const [k, v] of errorSamples) console.log(`  ${k}  ${v}`);
  }
  if (out) {
    writeFileSync(out, JSON.stringify(result, null, 2));
    console.log(`\n詳細結果：${out}`);
  }
}

/* ------------------------------ main ------------------------------ */

const main = { setup: () => setup(), teardown: () => teardown(rest[0]), run: () => run(rest[0], rest[1]) }[cmd ?? ""];
if (!main) {
  console.log("用法：npm run loadtest -- setup | run <網址> <代碼> [--users 300 --checkin-rate 5 --seconds 240 --out 檔案] | teardown <代碼>");
  process.exit(1);
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
