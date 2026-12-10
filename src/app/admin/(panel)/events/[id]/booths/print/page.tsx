import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LogoMark } from "@/components/ui";
import { getEventRole, requireAdminPage } from "@/lib/auth";
import { qrSvg } from "@/lib/qr";
import { baseUrl } from "@/lib/url";
import { listBooths } from "@/server/booths";
import { getEventById } from "@/server/events";
import PrintButton from "./print-button";

export const metadata: Metadata = { title: "列印攤位 QR Code" };

/** A4 直式每頁 2 張攤位立牌（可對折或裁切）。驗證碼不印在立牌上。 */
export default async function PrintBoothsPage({ params }: PageProps<"/admin/events/[id]/booths/print">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = await requireAdminPage();
  const role = await getEventRole(admin, id);
  const event = role ? await getEventById(id) : null;
  if (!event) notFound();
  const [list, base] = await Promise.all([listBooths(event.id), baseUrl()]);
  const qrs = await Promise.all(list.map((b) => qrSvg(`${base}/e/${event.code}/b/${b.publicCode}`)));

  return (
    <div>
      <style>{`@page { size: A4 portrait; margin: 10mm; }`}</style>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/admin/events/${event.id}/booths`} className="font-bold text-ink-soft hover:text-ink">
          ← 回攤位管理
        </Link>
        <p className="font-semibold text-ink-soft">共 {list.length} 個攤位，每頁 2 張。驗證碼不會印出，請另外告知攤位人員。</p>
        <PrintButton />
      </div>
      <div className="grid gap-6 print:block">
        {list.map((b, i) => (
          <section
            key={b.id}
            className="mx-auto flex h-[135mm] w-[190mm] break-inside-avoid flex-col items-center justify-between overflow-hidden rounded-[28px] border-[3px] border-ink bg-white p-8 text-center print:mb-[7mm] print:shadow-none"
            style={{ boxShadow: "0 6px 0 #2b2140", borderTop: `18px solid ${event.themeColor}` }}
          >
            <div className="flex w-full items-center justify-between text-sm font-bold text-ink-soft">
              <span className="flex items-center gap-2">
                <LogoMark size={26} /> {event.name}
              </span>
              <span>攤位集章</span>
            </div>
            <div className="flex w-full items-center justify-center gap-10">
              <div className="text-left">
                <div className="text-[64px] leading-none">{b.emoji}</div>
                <h2 className="mt-3 max-w-[85mm] text-[34px] font-black leading-tight">{b.name}</h2>
                {b.description && <p className="mt-2 max-w-[85mm] text-lg font-semibold text-ink-soft">{b.description}</p>}
              </div>
              <div
                className="w-[62mm] shrink-0 rounded-3xl border-[3px] border-ink p-2 [&>svg]:h-auto [&>svg]:w-full"
                dangerouslySetInnerHTML={{ __html: qrs[i] }}
              />
            </div>
            <p className="rounded-full border-[2.5px] border-ink bg-yellow px-6 py-2 text-xl font-black">
              {b.verifyMode === "staff"
                ? "🙋 打開手機集章卡的「我的集章 QR」，給攤位人員掃描就能集章！"
                : `📱 用手機相機掃描，集一個章！${b.verifyMode === "code" ? "（請向攤位人員索取驗證碼）" : ""}`}
            </p>
          </section>
        ))}
      </div>
    </div>
  );
}
