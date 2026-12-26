import { EventCover } from "@/components/event-cover";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { participants } from "@/db/schema";
import { Badge, Brand } from "@/components/ui";
import { qrSvg } from "@/lib/qr";
import { fmtSeq } from "@/lib/seq";
import { baseUrl } from "@/lib/url";
import { getEventByCode } from "@/server/events";
import { getRegistration, parseTicketCode, ticketPath } from "@/server/registrations";
import JoinButton from "./join-button";

export const metadata: Metadata = { title: "我的報到 QR", robots: { index: false, follow: false } };

const dateFmt = new Intl.DateTimeFormat("zh-TW", {
  month: "long",
  day: "numeric",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Taipei",
});

/** 個人票券頁（提醒信連結）：顯示個人報到 QR，報到處掃描即完成報到 */
export default async function TicketPage({ params }: PageProps<"/e/[code]/t/[ticket]">) {
  const { code, ticket } = await params;
  const event = await getEventByCode(code);
  const regId = parseTicketCode(ticket);
  if (!event || !regId) notFound();
  const reg = await getRegistration(event.id, regId);
  if (!reg) notFound();
  const db = await getDb();
  const p = reg.participantId
    ? (await db.select({ seq: participants.seq, verifiedAt: participants.verifiedAt }).from(participants).where(eq(participants.id, reg.participantId)).limit(1))[0]
    : null;
  const qr = await qrSvg(`${await baseUrl()}${ticketPath(event.code, reg.id)}`);
  const name = reg.fields.name ?? reg.fields.nickname ?? "來賓";

  return (
    <main className="bg-dots relative min-h-dvh overflow-hidden">
      <div className="relative mx-auto flex max-w-md flex-col gap-5 px-4 pb-12 pt-6">
        {event.mode === "forum" ? (
          <EventCover event={event} label="報到票券" />
        ) : (
          <>
        <header className="flex items-center justify-between">
          <Brand />
          <Badge tone="white">🎫 報到票券</Badge>
        </header>

        <section className="sticker relative overflow-hidden p-6 animate-rise" style={{ background: event.themeColor }}>
          <div className="absolute -right-6 -top-6 h-28 w-28 rounded-full border-[2.5px] border-ink bg-yellow" aria-hidden />
          <h1 className="relative text-[26px] font-black leading-tight text-white [text-shadow:0_2px_0_rgb(43_33_64_/_0.35)]">{event.name}</h1>
          <div className="relative mt-3 flex flex-wrap gap-2 text-sm">
            {event.startsAt && <Badge tone="white">📅 {dateFmt.format(event.startsAt)}</Badge>}
            {event.venue && <Badge tone="white">📍 {event.venue}</Badge>}
          </div>
        </section>
          </>
        )}

        <section className="sticker flex flex-col items-center p-6 text-center animate-rise">
          <p className="text-sm font-bold text-ink-soft">報名者</p>
          <p className="text-2xl font-black">{name}</p>
          {reg.fields.org && <p className="font-semibold text-ink-soft">{reg.fields.org}</p>}
          <div className="mt-2">
            {p?.verifiedAt ? (
              <Badge tone="mint">✓ 已完成報到 {fmtSeq(p.seq)}</Badge>
            ) : p ? (
              <Badge tone="yellow">已簽到 {fmtSeq(p.seq)}・尚未現場報到</Badge>
            ) : (
              <Badge tone="white">尚未報到</Badge>
            )}
          </div>
          <div
            className="mt-4 w-64 rounded-3xl border-[2.5px] border-ink bg-white p-3 [&>svg]:h-auto [&>svg]:w-full"
            dangerouslySetInnerHTML={{ __html: qr }}
          />
          <p className="mt-3 font-bold">到場時出示這個 QR，報到處掃描即完成報到</p>
          {event.modules.onsite && <p className="mt-1 text-sm font-semibold text-ink-soft">也可以掃會場的報到 QR，輸入大螢幕上的報到碼</p>}
          <p className="mt-3 text-xs font-semibold text-ink-soft">這是你的專屬 QR，請勿轉傳給他人。建議先截圖保存。</p>
        </section>

        {event.status !== "ended" && <JoinButton code={event.code} ticket={ticket} next={event.modules.onsite && !p?.verifiedAt ? "onsite" : "home"} />}
      </div>
    </main>
  );
}
