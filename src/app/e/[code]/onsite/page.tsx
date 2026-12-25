import { EventCover } from "@/components/event-cover";
import { E } from "@/components/icons";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar, Badge, Brand, Confetti } from "@/components/ui";
import { avatarBg } from "@/lib/avatars";
import { getMe } from "@/lib/participant";
import { fmtSeq } from "@/lib/seq";
import { getEventByCode } from "@/server/events";
import { SELF_CHECKIN } from "@/server/onsite";
import CheckinForm from "../checkin-form";
import OnsiteForm from "./onsite-form";

export const metadata: Metadata = { title: "現場報到" };

const timeFmt = new Intl.DateTimeFormat("zh-TW", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Taipei", hour12: false });

/** 現場報到：會場 QR 指向這裡。未簽到者一次填資料＋報到碼；已簽到者只輸入報到碼 */
export default async function OnsitePage({ params }: PageProps<"/e/[code]/onsite">) {
  const { code } = await params;
  const event = await getEventByCode(code);
  if (!event || !event.modules.onsite) notFound();
  const me = await getMe(event.id, null, { fresh: true });
  const ended = event.status === "ended";

  return (
    <main className="bg-dots relative min-h-dvh overflow-hidden" style={{ "--theme": event.themeColor } as React.CSSProperties}>
      <Confetti dense={!!me?.verifiedAt} />
      <div className="relative mx-auto flex max-w-md flex-col gap-5 px-4 pb-12 pt-6">
        {event.mode === "forum" ? (
          <EventCover event={event} label="現場報到" />
        ) : (
          <>
        <header className="flex items-center justify-between">
          <Brand />
          {me && (
            <Link href={`/e/${event.code}/home`} className="btn bg-white !min-h-10 !px-4 !text-sm">
              🏠 首頁
            </Link>
          )}
        </header>

        <section className="sticker relative overflow-hidden p-6 animate-rise" style={{ background: event.themeColor }}>
          <div className="absolute -right-6 -top-6 h-28 w-28 rounded-full border-[2.5px] border-ink bg-sky" aria-hidden />
          <p className="relative text-sm font-bold text-white/90">📍 現場報到</p>
          <h1 className="relative mt-1 text-[26px] font-black leading-tight text-white [text-shadow:0_2px_0_rgb(43_33_64_/_0.35)]">
            {event.name}
          </h1>
          {event.venue && (
            <div className="relative mt-3">
              <Badge tone="white">📍 {event.venue}</Badge>
            </div>
          )}
        </section>
          </>
        )}

        {ended ? (
          <div className="sticker p-6 text-center text-lg font-bold">活動已結束，報到已截止。謝謝你的參與<E> 🎉</E></div>
        ) : me?.verifiedAt ? (
          <section className="sticker flex flex-col items-center gap-3 bg-mint-soft p-6 text-center animate-pop">
            <span className="grid h-24 w-24 place-items-center rounded-full border-[3px] border-ink bg-mint text-5xl text-white shadow-[0_5px_0_#2b2140]">
              <E i="check">✓</E>
            </span>
            <h2 className="text-[28px] font-black">報到完成！</h2>
            {me.seq && (
              <div className="rounded-3xl border-[3px] border-ink bg-yellow px-6 py-2 shadow-[0_4px_0_#2b2140]">
                <p className="text-sm font-black">報到序號</p>
                <p className="font-display text-5xl font-bold leading-tight">{fmtSeq(me.seq)}</p>
              </div>
            )}
            <div className="flex items-center gap-3 rounded-2xl border-[2.5px] border-ink bg-white px-4 py-2">
              <Avatar name={me.displayName} emoji={me.avatar} bg={avatarBg(me.avatar)} size={40} />
              <span className="max-w-[160px] truncate text-lg font-black">{me.displayName}</span>
            </div>
            <p className="font-bold text-ink-soft">
              {timeFmt.format(me.verifiedAt)} 完成{me.verifiedBy === SELF_CHECKIN ? "自助報到" : "櫃台報到"}
            </p>
            <Link href={`/e/${event.code}/home`} className={event.mode === "forum" ? "btn mt-2 w-full bg-pink text-white" : "btn mt-2 w-full bg-yellow"}>
              進入活動首頁 →
            </Link>
          </section>
        ) : me ? (
          <OnsiteForm code={event.code} name={me.displayName} avatar={me.avatar} />
        ) : (
          <>
            <p className="rounded-2xl border-[2.5px] border-ink bg-yellow-soft px-4 py-3 text-center font-bold">
              第一次使用？填寫資料並輸入報到碼，一步完成報到！
            </p>
            <CheckinForm
              code={event.code}
              fields={event.checkinFields}
              needsPassword={!!event.accessPasswordHash}
              next={`/e/${event.code}/onsite`}
              onsite
            />
          </>
        )}

        <p className="text-center text-xs leading-relaxed text-ink-soft">
          報到資料僅用於本活動出席紀錄與互動，活動結束後由主辦單位依規定處理。
        </p>
      </div>
    </main>
  );
}
