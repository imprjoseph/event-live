import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { rateLimits } from "@/db/schema";

/**
 * 寄信（Gmail SMTP，多帳號依序備援）。
 * 環境變數：SMTP_1_USER / SMTP_1_PASS（應用程式密碼）、SMTP_2_…、最多 SMTP_5_…
 * 可選 SMTP_n_HOST（預設 smtp.gmail.com）、SMTP_n_PORT（預設 465）。
 * 第 1 個帳號優先；遇到每日寄送上限、登入失敗或連線問題時改用下一個，
 * 並把該帳號暫停一段時間（記在資料庫，多台伺服器共用），不會每封信都先撞一次上限。
 */
export type MailAccount = { index: number; user: string; pass: string; host: string; port: number };

export function mailAccounts(): MailAccount[] {
  const out: MailAccount[] = [];
  for (let i = 1; i <= 5; i++) {
    const user = process.env[`SMTP_${i}_USER`]?.trim();
    const pass = process.env[`SMTP_${i}_PASS`]?.replace(/\s+/g, "");
    if (!user || !pass) continue;
    out.push({ index: i, user, pass, host: process.env[`SMTP_${i}_HOST`] ?? "smtp.gmail.com", port: Number(process.env[`SMTP_${i}_PORT`] ?? 465) });
  }
  return out;
}

/** 後台顯示用：遮蔽帳號 */
export function maskAccount(user: string) {
  const [name, domain] = user.split("@");
  return `${name.slice(0, 3)}***@${domain ?? ""}`;
}

export class MailError extends Error {
  constructor(
    message: string,
    /** recipient＝收件人問題（換帳號也沒用）；unavailable＝所有帳號都無法寄送 */
    public kind: "recipient" | "unavailable",
  ) {
    super(message);
  }
}

const g = globalThis as unknown as { __mailTransports?: Map<number, Transporter> };
const transports = (g.__mailTransports ??= new Map());

function transportOf(a: MailAccount): Transporter {
  let t = transports.get(a.index);
  if (!t) {
    t = nodemailer.createTransport({
      host: a.host,
      port: a.port,
      secure: a.port === 465,
      auth: { user: a.user, pass: a.pass },
      // 同一次執行中重複使用連線，大量寄送時快很多
      pool: true,
      maxConnections: 1,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
    transports.set(a.index, t);
  }
  return t;
}

const downKey = (a: MailAccount) => `mail:down:${a.user.toLowerCase()}`;

async function downAccounts(accts: MailAccount[]): Promise<Set<string>> {
  if (!accts.length) return new Set();
  const db = await getDb();
  const rows = await db
    .select({ key: rateLimits.key })
    .from(rateLimits)
    .where(sql`${rateLimits.key} in ${accts.map(downKey)} and ${rateLimits.windowStart} + make_interval(secs => ${rateLimits.count}) > now()`);
  return new Set(rows.map((r) => r.key));
}

async function markDown(a: MailAccount, seconds: number) {
  const db = await getDb();
  await db
    .insert(rateLimits)
    .values({ key: downKey(a), count: seconds, windowStart: new Date() })
    .onConflictDoUpdate({ target: rateLimits.key, set: { count: seconds, windowStart: new Date() } });
}

/** 依 SMTP 錯誤判斷：收件人問題 → 不換帳號；上限／登入／連線 → 暫停此帳號並換下一個 */
export function classifySmtpError(e: unknown): { kind: "recipient" } | { kind: "account"; cooldownSec: number; reason: string } {
  const err = e as { responseCode?: number; response?: string; code?: string; message?: string };
  const text = `${err.response ?? ""} ${err.message ?? ""}`;
  const code = err.responseCode ?? 0;
  if (/5\.4\.5|sending limit|daily user sending|quota/i.test(text)) return { kind: "account", cooldownSec: 24 * 3600, reason: "已達每日寄送上限" };
  if (code === 535 || /5\.7\.8|username and password|invalid login|EAUTH/i.test(text) || err.code === "EAUTH")
    return { kind: "account", cooldownSec: 3600, reason: "登入失敗（請確認應用程式密碼）" };
  if (code >= 550 && code < 560 && /5\.1\.[0-9]|recipient|mailbox|address/i.test(text)) return { kind: "recipient" };
  if (code === 553 || code === 501) return { kind: "recipient" };
  return { kind: "account", cooldownSec: 15 * 60, reason: "暫時無法寄送" };
}

export type MailInput = { to: string; subject: string; html: string; text: string; fromName: string };

export async function sendMail(m: MailInput): Promise<{ via: string }> {
  const accts = mailAccounts();
  if (!accts.length) throw new MailError("尚未設定寄信帳號", "unavailable");
  const down = await downAccounts(accts);
  const reasons: string[] = [];
  for (const a of accts) {
    if (down.has(downKey(a))) {
      reasons.push(`${maskAccount(a.user)} 暫停中`);
      continue;
    }
    try {
      await transportOf(a).sendMail({
        from: { name: m.fromName.slice(0, 60), address: a.user },
        to: m.to,
        subject: m.subject,
        html: m.html,
        text: m.text,
      });
      return { via: a.user };
    } catch (e) {
      const c = classifySmtpError(e);
      if (c.kind === "recipient") throw new MailError("收件地址無法寄達，請確認 Email 是否正確", "recipient");
      console.error(`[mail] ${maskAccount(a.user)} failed:`, (e as Error).message);
      transports.delete(a.index);
      await markDown(a, c.cooldownSec);
      reasons.push(`${maskAccount(a.user)} ${c.reason}`);
    }
  }
  throw new MailError(`所有寄信帳號目前都無法寄送：${reasons.join("；")}`, "unavailable");
}

/** 是否至少有一個帳號目前可以寄信 */
export async function mailReady() {
  const accts = mailAccounts();
  return (await downAccounts(accts)).size < accts.length;
}

/** 後台顯示：各帳號狀態 */
export async function mailStatus() {
  const accts = mailAccounts();
  const down = await downAccounts(accts);
  return accts.map((a) => ({ index: a.index, account: maskAccount(a.user), down: down.has(downKey(a)) }));
}
