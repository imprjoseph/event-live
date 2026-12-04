import "server-only";
import { and, eq, gt, isNull, lt, ne, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { events, registrations } from "@/db/schema";
import { MailError, sendMail, type MailInput } from "@/lib/mailer";
import { buildReminderEmail, isReminderDay } from "@/lib/reminder-email";
import { baseUrl } from "@/lib/url";
import type { EventRow } from "./events";
import { ticketCode, ticketPath } from "./registrations";

/** 收件地址錯誤等不會因重寄而成功的失敗，加此前綴後不再自動重寄 */
const PERMANENT = "[無法寄達] ";

type Sender = (m: MailInput) => Promise<{ via: string }>;

async function emailFor(event: EventRow, reg: { id: string; fields: Record<string, string> }) {
  const base = process.env.APP_URL?.replace(/\/$/, "") ?? (await baseUrl());
  return buildReminderEmail({
    eventName: event.name,
    tagline: event.tagline,
    startsAt: event.startsAt,
    venue: event.venue,
    themeColor: event.themeColor,
    name: reg.fields.name ?? reg.fields.nickname ?? "您",
    note: event.reminderNote,
    ticketUrl: `${base}${ticketPath(event.code, reg.id)}`,
    qrUrl: `${base}/api/t/${ticketCode(reg.id)}`,
    onsite: !!event.modules.onsite,
  });
}

/**
 * 寄送會前提醒給尚未寄過的報名者（有 Email 者）。
 * 每筆先以條件更新「認領」，多台伺服器或連按兩次也不會重複寄出。
 * 所有寄信帳號都無法使用時停止，剩下的下次再寄。
 */
export async function sendReminders(event: EventRow, opts: { limit?: number; deadlineMs?: number; send?: Sender } = {}) {
  const db = await getDb();
  const send = opts.send ?? sendMail;
  const deadline = Date.now() + (opts.deadlineMs ?? 240_000);
  const limit = opts.limit ?? 200;
  let sent = 0;
  let failed = 0;
  let stopped: string | null = null;

  for (let n = 0; n < limit && Date.now() < deadline; n++) {
    const [reg] = await db
      .update(registrations)
      .set({ reminderClaimedAt: new Date() })
      .where(
        sql`${registrations.id} = (
          select id from ${registrations}
          where ${registrations.eventId} = ${event.id}
            and ${registrations.reminderSentAt} is null
            and coalesce(${registrations.fields}->>'email', '') <> ''
            and (${registrations.reminderError} is null or ${registrations.reminderError} not like ${PERMANENT + "%"})
            and (${registrations.reminderClaimedAt} is null or ${registrations.reminderClaimedAt} < now() - interval '10 minutes')
          order by ${registrations.createdAt}
          limit 1
          for update skip locked
        )`,
      )
      .returning();
    if (!reg) break;
    const mail = await emailFor(event, reg);
    try {
      const { via } = await send({ to: reg.fields.email, ...mail, fromName: event.name });
      await db
        .update(registrations)
        .set({ reminderSentAt: new Date(), reminderVia: via, reminderError: null, reminderClaimedAt: null })
        .where(eq(registrations.id, reg.id));
      sent++;
    } catch (e) {
      const unavailable = e instanceof MailError && e.kind === "unavailable";
      const msg = e instanceof MailError ? e.message : "寄送失敗";
      await db
        .update(registrations)
        .set(
          unavailable
            ? // 帳號全數無法使用不是這位收件人的問題：不記錯誤，下次照常寄
              { reminderClaimedAt: null }
            : // 保留認領時間：暫時性錯誤 10 分鐘後的下一輪才重試，避免同一輪反覆寄同一人
              { reminderError: (e instanceof MailError && e.kind === "recipient" ? PERMANENT : "") + msg },
        )
        .where(eq(registrations.id, reg.id));
      if (unavailable) {
        stopped = msg;
        break;
      }
      failed++;
    }
  }
  const [{ remaining }] = await db
    .select({ remaining: sql<number>`count(*)::int` })
    .from(registrations)
    .where(
      and(
        eq(registrations.eventId, event.id),
        isNull(registrations.reminderSentAt),
        sql`coalesce(${registrations.fields}->>'email', '') <> ''`,
        or(isNull(registrations.reminderError), sql`${registrations.reminderError} not like ${PERMANENT + "%"}`),
      ),
    );
  return { sent, failed, remaining, stopped };
}

/** 寄一封測試信（用第一位報名者或範例資料的內容） */
export async function sendTestReminder(event: EventRow, to: string, send: Sender = sendMail) {
  const db = await getDb();
  const [sample] = await db.select().from(registrations).where(eq(registrations.eventId, event.id)).limit(1);
  const mail = await emailFor(event, sample ?? { id: "00000000-0000-0000-0000-000000000000", fields: { name: "王小明" } });
  return send({ to, ...mail, subject: `[測試] ${mail.subject}`, fromName: event.name });
}

/** 讓某位報名者可以重新收到提醒（例如修正 Email 後） */
export async function resetReminder(eventId: string, registrationId: string) {
  const db = await getDb();
  await db
    .update(registrations)
    .set({ reminderSentAt: null, reminderError: null, reminderClaimedAt: null })
    .where(and(eq(registrations.eventId, eventId), eq(registrations.id, registrationId)));
}

/** 排程（每天台灣時間早上 9 點）：寄出今天到期的會前提醒 */
export async function runScheduledReminders(now = new Date(), load: (id: string) => Promise<EventRow | null>) {
  const db = await getDb();
  const candidates = await db
    .select({ id: events.id, startsAt: events.startsAt, schedule: events.reminderSchedule, runAt: events.reminderRunAt })
    .from(events)
    .where(and(ne(events.reminderSchedule, "off"), ne(events.status, "ended"), sql`${events.modules}->>'reg' = 'true'`, gt(events.startsAt, now)));
  const out: { eventId: string; sent: number; failed: number; remaining: number; stopped: string | null }[] = [];
  for (const c of candidates) {
    if (!c.startsAt) continue;
    const days = c.schedule === "d2" ? 2 : 1;
    if (!isReminderDay(c.startsAt, days, now)) continue;
    // 同一天只跑一次（排程重試時不重複）
    const [claimed] = await db
      .update(events)
      .set({ reminderRunAt: now })
      .where(and(eq(events.id, c.id), or(isNull(events.reminderRunAt), lt(events.reminderRunAt, new Date(now.getTime() - 20 * 3600_000)))))
      .returning({ id: events.id });
    if (!claimed) continue;
    const event = await load(c.id);
    if (!event) continue;
    out.push({ eventId: c.id, ...(await sendReminders(event, { limit: 400, deadlineMs: 240_000 })) });
  }
  return out;
}
