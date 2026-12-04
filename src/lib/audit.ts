import "server-only";
import { getDb } from "@/db";
import { auditLogs } from "@/db/schema";

type Actor = { type: "admin" | "participant" | "staff" | "system"; id?: string | null; name?: string | null };

export async function audit(
  eventId: string | null,
  actor: Actor,
  action: string,
  detail: Record<string, unknown> = {},
  ip?: string,
): Promise<void> {
  const db = await getDb();
  await db.insert(auditLogs).values({
    eventId,
    actorType: actor.type,
    actorId: actor.id ?? null,
    actorName: actor.name ?? null,
    action,
    detail,
    ip: ip ?? null,
  });
}
