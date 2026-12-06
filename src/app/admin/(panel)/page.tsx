import type { Metadata } from "next";
import Link from "next/link";
import { count, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { eventMembers, events, participants } from "@/db/schema";
import { Badge, MODE_EMOJI, MODE_LABEL } from "@/components/ui";
import { requireAdminPage } from "@/lib/auth";

export const metadata: Metadata = { title: "活動列表" };

const STATUS = { draft: ["草稿", "white"], live: ["進行中", "mint"], ended: ["已結束", "pink"] } as const;

export default async function EventsPage() {
  const admin = await requireAdminPage();
  const db = await getDb();
  const list = admin.isSuperAdmin
    ? await db.select().from(events).orderBy(desc(events.createdAt))
    : await db
        .select({ e: events })
        .from(eventMembers)
        .innerJoin(events, eq(events.id, eventMembers.eventId))
        .where(eq(eventMembers.userId, admin.id))
        .orderBy(desc(events.createdAt))
        .then((r) => r.map((x) => x.e));

  const counts = list.length
    ? await db
        .select({ eventId: participants.eventId, n: count() })
        .from(participants)
        .where(inArray(participants.eventId, list.map((e) => e.id)))
        .groupBy(participants.eventId)
    : [];
  const countOf = new Map(counts.map((c) => [c.eventId, c.n]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black">
            我的<span className="highlight">活動</span>
          </h1>
          <p className="mt-1 font-semibold text-ink-soft">建立活動、產生 QR Code，現場就能開始互動</p>
        </div>
        <div className="flex flex-wrap gap-3">
          {admin.isSuperAdmin && (
            <>
              <Link href="/admin/accounts" className="btn bg-white">
                🪪 帳號管理
              </Link>
              <Link href="/admin/audit" className="btn bg-white">
                🔐 系統紀錄
              </Link>
            </>
          )}
          <Link href="/admin/events/new" className="btn bg-pink text-white">
            ＋ 建立新活動
          </Link>
        </div>
      </div>

      {list.length === 0 ? (
        <div className="sticker grid place-items-center p-12 text-center">
          <p className="text-6xl">🎪</p>
          <p className="mt-3 text-xl font-black">還沒有活動</p>
          <p className="text-ink-soft">點右上角「建立新活動」開始吧！</p>
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((e) => {
            const [label, tone] = STATUS[e.status];
            return (
              <li key={e.id}>
                <Link
                  href={`/admin/events/${e.id}`}
                  className="sticker focus-ring block overflow-hidden transition-transform hover:-translate-y-1"
                >
                  <div className="h-3" style={{ background: e.themeColor }} />
                  <div className="p-5">
                    <div className="flex items-center justify-between gap-2">
                      <Badge tone="white">
                        {MODE_EMOJI[e.mode]} {MODE_LABEL[e.mode]}
                      </Badge>
                      <Badge tone={tone}>{label}</Badge>
                    </div>
                    <h2 className="mt-3 line-clamp-2 text-xl font-black">{e.name}</h2>
                    <p className="mt-1 font-display text-sm text-ink-soft">/{e.code}</p>
                    <p className="mt-4 font-bold">
                      👥 <span className="font-display text-lg">{countOf.get(e.id) ?? 0}</span> 人簽到
                    </p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
