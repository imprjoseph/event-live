import "server-only";
import { and, asc, eq, ilike, ne, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { drawResults, participants, prizes } from "@/db/schema";
import { idHint } from "@/lib/mask";
import { parseSeqQuery } from "@/lib/seq";
import { searchUnlinkedRegistrations } from "./registrations";

export type DeskPerson = {
  /** participant＝已簽到的參與者；registration＝已報名但尚未簽到（id 為報名 ID） */
  kind: "participant" | "registration";
  id: string;
  name: string;
  displayName: string;
  avatar: string;
  idHint: string;
  seq: number | null;
  verifiedAt: number | null;
  verifiedBy: string | null;
  wins: { resultId: string; prize: string; emoji: string; status: "won" | "backup"; claimedAt: number | null; claimedBy: string | null }[];
};

export async function deskPerson(eventId: string, participantId: string): Promise<DeskPerson | null> {
  const db = await getDb();
  const [p] = await db
    .select()
    .from(participants)
    .where(and(eq(participants.id, participantId), eq(participants.eventId, eventId)))
    .limit(1);
  if (!p) return null;
  const wins = await db
    .select({
      resultId: drawResults.id,
      prize: prizes.name,
      emoji: prizes.emoji,
      status: drawResults.status,
      claimedAt: drawResults.claimedAt,
      claimedBy: drawResults.claimedBy,
    })
    .from(drawResults)
    .innerJoin(prizes, eq(prizes.id, drawResults.prizeId))
    .where(and(eq(drawResults.participantId, p.id), ne(drawResults.status, "revoked")))
    .orderBy(asc(prizes.sort), asc(drawResults.createdAt));
  return {
    kind: "participant",
    id: p.id,
    name: p.fields.name ?? p.fields.nickname ?? p.displayName,
    displayName: p.displayName,
    avatar: p.avatar,
    idHint: idHint(p.fields),
    seq: p.seq,
    verifiedAt: p.verifiedAt?.getTime() ?? null,
    verifiedBy: p.verifiedBy,
    wins: wins.map((w) => ({
      ...w,
      status: w.status as "won" | "backup",
      claimedAt: w.claimedAt?.getTime() ?? null,
    })),
  };
}

/** 以報到序號、姓名、暱稱、員工編號、手機末 4 碼或 Email 搜尋（工作人員手動查詢用） */
export async function deskSearch(eventId: string, q: string): Promise<DeskPerson[]> {
  const term = q.trim().slice(0, 40);
  if (term.length < 1) return [];
  const seqQ = parseSeqQuery(term);
  const like = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const db = await getDb();
  const rows = await db
    .select({ id: participants.id })
    .from(participants)
    .where(
      and(
        eq(participants.eventId, eventId),
        or(
          ilike(participants.displayName, like),
          sql`${participants.fields}->>'name' ilike ${like}`,
          sql`${participants.fields}->>'nickname' ilike ${like}`,
          sql`upper(${participants.fields}->>'employeeId') = upper(${term})`,
          /^\d{4}$/.test(term) ? sql`right(regexp_replace(${participants.fields}->>'phone', '\\D', '', 'g'), 4) = ${term}` : sql`false`,
          sql`lower(${participants.fields}->>'email') = lower(${term})`,
          seqQ !== null ? eq(participants.seq, seqQ) : sql`false`,
        ),
      ),
    )
    .limit(8);
  const out = (await Promise.all(rows.map((r) => deskPerson(eventId, r.id)))).filter((p): p is DeskPerson => !!p);
  // 已報名但還沒簽到的人也要找得到（工作人員可直接幫他完成報到）
  const regs = await searchUnlinkedRegistrations(eventId, term, 8 - Math.min(out.length, 6));
  return [...out, ...regs.map(regPerson)];
}

export function regPerson(r: { id: string; fields: Record<string, string> }): DeskPerson {
  return {
    kind: "registration",
    id: r.id,
    name: r.fields.name ?? r.fields.nickname ?? "來賓",
    displayName: r.fields.name ?? "",
    avatar: "📝",
    idHint: [idHint(r.fields), r.fields.org].filter(Boolean).join("・"),
    seq: null,
    verifiedAt: null,
    verifiedBy: null,
    wins: [],
  };
}

/** 現場報到：重複掃描不會覆蓋第一次的時間 */
export async function verifyParticipant(eventId: string, participantId: string, by: string) {
  const db = await getDb();
  const rows = await db
    .update(participants)
    .set({ verifiedAt: sql`coalesce(${participants.verifiedAt}, now())`, verifiedBy: sql`coalesce(${participants.verifiedBy}, ${by})` })
    .where(and(eq(participants.id, participantId), eq(participants.eventId, eventId)))
    .returning({ id: participants.id });
  return rows.length > 0;
}
