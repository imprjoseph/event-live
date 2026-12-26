import "server-only";
import { err } from "@/lib/http";
import { and, count, desc, eq, ilike, isNotNull, isNull, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { events, participants, registrations } from "@/db/schema";
import { AVATARS } from "@/lib/avatars";
import { hmac, randomToken, safeEqual } from "@/lib/crypto";
import { identityHash } from "@/lib/identity";
import { forgetParticipant } from "@/lib/participant";
import { publish } from "@/lib/realtime";
import type { ImportRow } from "@/lib/registration-import";
import { assertFieldsCurrent, lockEvent } from "./checkin-fields";
import { checkinCount, type EventRow } from "./events";
import { insertParticipant } from "./participants";

export type Registration = typeof registrations.$inferSelect;

/* ------------------------------------------------------------------ */
/* 個人報到 QR：HL2.{報名ID}.{HMAC}，不含個資；可直接放在網址中           */
/* ------------------------------------------------------------------ */

export function ticketCode(registrationId: string) {
  return `HL2.${registrationId}.${hmac(`ticket:${registrationId}`).slice(0, 20)}`;
}

/** 接受純代碼或包含代碼的網址（來賓自己用手機掃也能打開票券頁） */
export function parseTicketCode(input: string): string | null {
  const m = /HL2\.([0-9a-f-]{36})\.([A-Za-z0-9_-]{20})/.exec(input.trim());
  if (!m) return null;
  return safeEqual(m[2], hmac(`ticket:${m[1]}`).slice(0, 20)) ? m[1] : null;
}

export const ticketPath = (eventCode: string, registrationId: string) => `/e/${eventCode}/t/${ticketCode(registrationId)}`;

export function newRegToken() {
  return randomToken(24);
}

/* ------------------------------------------------------------------ */
/* 匯入                                                                */
/* ------------------------------------------------------------------ */

/**
 * 依身分雜湊新增或更新報名資料（同一人重複報名只會有一筆，資料以最新為準）。
 * 已簽到的參與者會自動連結。
 */
export async function upsertRegistrations(event: EventRow, rows: ImportRow[], source: "sheet" | "csv") {
  if (event.anonymizedAt) throw err.conflict("這場活動的個資已清除，不再接受報名名單", "event_anonymized");
  const db = await getDb();
  let inserted = 0;
  let updated = 0;
  const seen = new Set<string>();
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows
      .slice(i, i + 200)
      .map((r) => ({ eventId: event.id, identityHash: identityHash(event.id, event.checkinFields, r.values), fields: r.values, source }))
      // 同一批內重複的人只取最後一筆，避免 ON CONFLICT 同列更新兩次
      .reverse()
      .filter((r) => {
        if (seen.has(r.identityHash)) return false;
        seen.add(r.identityHash);
        return true;
      })
      .reverse();
    if (!chunk.length) continue;
    const res = await db.transaction(async (tx) => {
      await lockEvent(tx, event.id);
      const [ev] = await tx.select({ fields: events.checkinFields }).from(events).where(eq(events.id, event.id)).limit(1);
      assertFieldsCurrent(ev?.fields, event.checkinFields);
      return tx
        .insert(registrations)
        .values(chunk)
        .onConflictDoUpdate({
          target: [registrations.eventId, registrations.identityHash],
          set: { fields: sql`excluded.fields`, source: sql`excluded.source`, updatedAt: new Date() },
        })
        .returning({ inserted: sql<boolean>`(xmax = 0)` });
    });
    for (const r of res) {
      if (r.inserted) inserted++;
      else updated++;
    }
  }
  await db.execute(sql`
    update ${registrations} r set participant_id = p.id
    from ${participants} p
    where r.event_id = ${event.id} and r.participant_id is null
      and p.event_id = r.event_id and p.identity_hash = r.identity_hash`);
  await db.update(events).set({ regSyncedAt: new Date() }).where(eq(events.id, event.id));
  return { inserted, updated };
}

/**
 * 參與者自行簽到後：若有對應的報名資料就連結，並把報名時填的選填欄位（單位、職稱、Email）補進參與者資料。
 * 簽到時填的值優先。
 */
export async function linkRegistration(eventId: string, participantId: string, idHash: string) {
  const db = await getDb();
  const [reg] = await db
    .update(registrations)
    .set({ participantId, updatedAt: new Date() })
    .where(and(eq(registrations.eventId, eventId), eq(registrations.identityHash, idHash), isNull(registrations.participantId)))
    .returning({ fields: registrations.fields });
  if (!reg) return false;
  await db
    .update(participants)
    .set({ fields: sql`${JSON.stringify(reg.fields)}::jsonb || ${participants.fields}` })
    .where(eq(participants.id, participantId));
  forgetParticipant(participantId);
  return true;
}

/** 由報名資料取得（必要時建立）參與者：工作人員掃個人 QR、來賓點提醒信連結時使用 */
export async function ensureParticipant(event: EventRow, reg: Registration) {
  const db = await getDb();
  if (reg.participantId) {
    const [p] = await db.select().from(participants).where(eq(participants.id, reg.participantId)).limit(1);
    if (p) return { participant: p, created: false };
  }
  const name = reg.fields.name ?? reg.fields.nickname ?? "來賓";
  let p = await insertParticipant({
    eventId: event.id,
    identityHash: reg.identityHash,
    displayName: name.slice(0, 16),
    avatar: AVATARS[Math.abs(hashCode(reg.id)) % AVATARS.length],
    fields: reg.fields,
  });
  const created = !!p;
  if (!p) {
    // 本人已用相同資料自行簽到過
    [p] = await db
      .select()
      .from(participants)
      .where(and(eq(participants.eventId, event.id), eq(participants.identityHash, reg.identityHash)))
      .limit(1);
  }
  if (!p) throw new Error("participant_missing");
  await db.update(registrations).set({ participantId: p.id, updatedAt: new Date() }).where(eq(registrations.id, reg.id));
  if (created) {
    await publish(event.id, "checkin.created", {
      participant: { id: p.id, name: p.displayName, avatar: p.avatar, at: p.checkedInAt.getTime() },
      count: await checkinCount(event.id),
    });
  }
  return { participant: p, created };
}

function hashCode(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

/* ------------------------------------------------------------------ */
/* 查詢                                                                */
/* ------------------------------------------------------------------ */

export async function getRegistration(eventId: string, id: string): Promise<Registration | null> {
  const db = await getDb();
  const [r] = await db
    .select()
    .from(registrations)
    .where(and(eq(registrations.eventId, eventId), eq(registrations.id, id)))
    .limit(1);
  return r ?? null;
}

export async function regStats(eventId: string) {
  const db = await getDb();
  const [r] = await db
    .select({
      total: count(),
      checkedIn: sql<number>`count(${registrations.participantId})::int`,
      arrived: sql<number>`count(${participants.verifiedAt})::int`,
      withEmail: sql<number>`count(*) filter (where coalesce(${registrations.fields}->>'email', '') <> '')::int`,
      sent: sql<number>`count(${registrations.reminderSentAt})::int`,
      failed: sql<number>`count(*) filter (where ${registrations.reminderError} is not null and ${registrations.reminderSentAt} is null)::int`,
    })
    .from(registrations)
    .leftJoin(participants, eq(participants.id, registrations.participantId))
    .where(eq(registrations.eventId, eventId));
  return {
    total: r?.total ?? 0,
    checkedIn: r?.checkedIn ?? 0,
    arrived: r?.arrived ?? 0,
    withEmail: r?.withEmail ?? 0,
    sent: r?.sent ?? 0,
    failed: r?.failed ?? 0,
  };
}

export type RegFilter = "all" | "absent" | "arrived" | "failed" | "unsent";

export async function listRegistrations(eventId: string, opts: { q?: string; filter?: RegFilter; page?: number; pageSize?: number } = {}) {
  const db = await getDb();
  const pageSize = opts.pageSize ?? 50;
  const page = Math.max(1, opts.page ?? 1);
  const conds = [eq(registrations.eventId, eventId)];
  const q = opts.q?.trim().slice(0, 40);
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    conds.push(
      or(
        sql`${registrations.fields}->>'name' ilike ${like}`,
        sql`${registrations.fields}->>'org' ilike ${like}`,
        sql`${registrations.fields}->>'email' ilike ${like}`,
        sql`${registrations.fields}->>'phone' like ${like}`,
      )!,
    );
  }
  if (opts.filter === "absent") conds.push(isNull(participants.verifiedAt));
  if (opts.filter === "arrived") conds.push(isNotNull(participants.verifiedAt));
  if (opts.filter === "failed") conds.push(and(isNotNull(registrations.reminderError), isNull(registrations.reminderSentAt))!);
  if (opts.filter === "unsent") conds.push(and(isNull(registrations.reminderSentAt), sql`coalesce(${registrations.fields}->>'email', '') <> ''`)!);
  const where = and(...conds);
  const [rows, [{ n }]] = await Promise.all([
    db
      .select({
        id: registrations.id,
        fields: registrations.fields,
        source: registrations.source,
        createdAt: registrations.createdAt,
        reminderSentAt: registrations.reminderSentAt,
        reminderError: registrations.reminderError,
        reminderVia: registrations.reminderVia,
        participantId: registrations.participantId,
        seq: participants.seq,
        verifiedAt: participants.verifiedAt,
        verifiedBy: participants.verifiedBy,
      })
      .from(registrations)
      .leftJoin(participants, eq(participants.id, registrations.participantId))
      .where(where)
      .orderBy(desc(registrations.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ n: count() }).from(registrations).leftJoin(participants, eq(participants.id, registrations.participantId)).where(where),
  ]);
  return { rows, total: n, page, pages: Math.max(1, Math.ceil(n / pageSize)) };
}

/** 報到台搜尋：尚未簽到（沒有參與者）的報名者 */
export async function searchUnlinkedRegistrations(eventId: string, term: string, limit = 8) {
  const db = await getDb();
  const like = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  return db
    .select()
    .from(registrations)
    .where(
      and(
        eq(registrations.eventId, eventId),
        isNull(registrations.participantId),
        or(
          sql`${registrations.fields}->>'name' ilike ${like}`,
          /^\d{4}$/.test(term) ? sql`right(${registrations.fields}->>'phone', 4) = ${term}` : sql`false`,
          sql`lower(${registrations.fields}->>'email') = lower(${term})`,
          sql`upper(${registrations.fields}->>'employeeId') = upper(${term})`,
          ilike(sql`${registrations.fields}->>'org'`, like),
        ),
      ),
    )
    .limit(limit);
}
