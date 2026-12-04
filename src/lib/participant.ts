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

/*
 * 參與者資料快取（15 秒）：輪詢熱門路徑不必每次查 participants。
 * 撤銷 token（tokenVersion+1）時請呼叫 forgetParticipant，或最多 15 秒後生效。
 */
const gp = globalThis as unknown as { __meCache?: Map<string, { at: number; row: Me }> };
const meCache = (gp.__meCache ??= new Map());
const ME_TTL = 15_000;

export function forgetParticipant(id: string) {
  meCache.delete(id);
}

/** 更新快取中的欄位（例如 lastSeenAt），不存在時忽略 */
export function patchParticipantCache(id: string, patch: Partial<Me>) {
  const hit = meCache.get(id);
  if (hit) hit.row = { ...hit.row, ...patch };
}

async function loadParticipant(id: string, fresh = false): Promise<Me | null> {
  const hit = meCache.get(id);
  if (!fresh && hit && Date.now() - hit.at < ME_TTL) return hit.row;
  const db = await getDb();
  const rows = await db.select().from(participants).where(eq(participants.id, id)).limit(1);
  const row = rows[0] ?? null;
  if (row) {
    if (meCache.size > 20_000) meCache.clear(); // 上限保護
    meCache.set(id, { at: Date.now(), row });
  } else meCache.delete(id);
  return row;
}

/**
 * 由 cookie（或 x-participant-token header，供 cookie 被清除時以 localStorage 備援）取得目前參與者。
 * fresh=true 略過快取：多台伺服器時，別台更新的狀態（例如剛完成報到）不會被本機快取蓋掉。
 */
export async function getMe(eventId: string, headerToken?: string | null, opts: { fresh?: boolean } = {}): Promise<Me | null> {
  const token = (await cookies()).get(participantCookie(eventId))?.value ?? headerToken ?? null;
  const parsed = parseSignedId(token);
  if (!parsed) return null;
  const p = await loadParticipant(parsed.id, opts.fresh);
  if (!p || p.eventId !== eventId) return null;
  return verifySignedId(SCOPE, token, p.tokenVersion) ? p : null;
}

export { identityHash, normalizeValue } from "./identity";
