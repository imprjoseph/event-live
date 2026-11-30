import "server-only";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { participants } from "@/db/schema";
import { parseSignedId, signId, verifySignedId } from "./crypto";

const SCOPE = "participant";
export const participantCookie = (eventId: string) => `el_p_${eventId.slice(0, 8)}`;

export type Me = typeof participants.$inferSelect;

export function participantToken(p: { id: string; tokenVersion: number }) {
  return signId(SCOPE, p.id, p.tokenVersion);
}

export async function setParticipantCookie(eventId: string, token: string) {
  (await cookies()).set(participantCookie(eventId), token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

/** 由 cookie（或 x-participant-token header，供 cookie 被清除時以 localStorage 備援）取得目前參與者 */
export async function getMe(eventId: string, headerToken?: string | null): Promise<Me | null> {
  const token = (await cookies()).get(participantCookie(eventId))?.value ?? headerToken ?? null;
  const parsed = parseSignedId(token);
  if (!parsed) return null;
  const db = await getDb();
  const rows = await db.select().from(participants).where(eq(participants.id, parsed.id)).limit(1);
  const p = rows[0];
  if (!p || p.eventId !== eventId) return null;
  return verifySignedId(SCOPE, token, p.tokenVersion) ? p : null;
}

export { identityHash, normalizeValue } from "./identity";
