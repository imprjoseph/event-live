import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getEventRole, requireAdminPage } from "@/lib/auth";
import { getEventById } from "@/server/events";
import DeskApp from "./desk-app";

export const metadata: Metadata = { title: "報到／領獎台" };

/** 工作人員用的報到／領獎台，建議用平板開啟（staff 以上權限） */
export default async function DeskPage({ params }: PageProps<"/admin/events/[id]/desk">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = await requireAdminPage();
  const role = await getEventRole(admin, id);
  const event = role ? await getEventById(id) : null;
  if (!event) notFound();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href={`/admin/events/${event.id}`} className="font-bold text-ink-soft hover:text-ink">
            ← 回活動控制台
          </Link>
          <h1 className="mt-2 text-3xl font-black">
            📋 報到／<span className="highlight">領獎台</span>
          </h1>
          <p className="font-semibold text-ink-soft">{event.name}</p>
        </div>
      </div>
      {event.modules.desk ? (
        <DeskApp eventId={event.id} drawEnabled={event.modules.draw} />
      ) : (
        <div className="sticker bg-yellow-soft p-5 font-bold">此活動尚未開啟「現場報到／領獎」模組，請到活動設定勾選。</div>
      )}
    </div>
  );
}
