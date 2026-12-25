import { ToneRoot } from "@/components/tone-root";
import { E } from "@/components/icons";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LogoMark } from "@/components/ui";
import { getEventRole, requireAdminPage } from "@/lib/auth";
import { qrSvg } from "@/lib/qr";
import { baseUrl } from "@/lib/url";
import { getEventById } from "@/server/events";
import PrintButton from "../../booths/print/print-button";

export const metadata: Metadata = { title: "列印報到 QR" };

/** A4 直式報到海報。報到碼不印在海報上（由大螢幕、看板或主持人公布） */
export default async function PrintOnsitePage({ params }: PageProps<"/admin/events/[id]/onsite/print">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = await requireAdminPage();
  const role = await getEventRole(admin, id);
  const event = role ? await getEventById(id) : null;
  if (!event || !event.modules.onsite) notFound();
  const qr = await qrSvg(`${await baseUrl()}/e/${event.code}/onsite`);
  const steps = [
    ["📱", "手機相機掃描 QR"],
    ["🔢", "輸入現場公布的 4 位數報到碼"],
    ["✅", "完成報到"],
  ];

  return (
    <ToneRoot mode={event.mode} themeColor={event.themeColor}>
      <style>{`@page { size: A4 portrait; margin: 10mm; }`}</style>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/admin/events/${event.id}/onsite`} className="font-bold text-ink-soft hover:text-ink">
          ← 回現場報到
        </Link>
        <p className="font-semibold text-ink-soft">報到碼不會印出，請由大螢幕、報到碼看板或主持人公布。</p>
        <PrintButton />
      </div>
      <section
        className="mx-auto flex h-[277mm] w-[190mm] flex-col items-center justify-between overflow-hidden rounded-[28px] border-[3px] border-ink bg-white p-10 text-center print:shadow-none"
        style={{ boxShadow: event.mode === "forum" ? undefined : "0 6px 0 #2b2140", borderTop: `24px solid ${event.themeColor}` }}
      >
        <div className="flex w-full items-center justify-between text-base font-bold text-ink-soft">
          <span className="flex items-center gap-2">
            <LogoMark size={30} /> {event.name}
          </span>
          {event.venue && <span><E i="pin">📍</E> {event.venue}</span>}
        </div>
        <div>
          <p className="text-[30px] font-black text-ink-soft">歡迎蒞臨</p>
          <h1 className="mt-1 text-[64px] font-black leading-tight">
            <E>📍 </E>現場<span className="highlight">報到</span>
          </h1>
        </div>
        <div
          className="w-[110mm] rounded-[28px] border-[3px] border-ink p-4 [&>svg]:h-auto [&>svg]:w-full"
          dangerouslySetInnerHTML={{ __html: qr }}
        />
        <ol className="grid w-full grid-cols-3 gap-4">
          {steps.map(([emoji, text], i) => (
            <li key={i} className="rounded-3xl border-[2.5px] border-ink bg-cream px-3 py-4">
              <span className="grid mx-auto h-10 w-10 place-items-center rounded-full border-[2.5px] border-ink bg-yellow text-lg font-black">{i + 1}</span>
              <p className="emo mt-2 text-3xl">{emoji}</p>
              <p className="mt-1 text-lg font-black leading-snug">{text}</p>
            </li>
          ))}
        </ol>
        <p className="rounded-full border-[2.5px] border-ink bg-yellow px-6 py-2 text-xl font-black">免下載 App・免排隊・10 秒完成</p>
      </section>
    </ToneRoot>
  );
}
