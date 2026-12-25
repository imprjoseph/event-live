import { EventCover } from "@/components/event-cover";
import { E } from "@/components/icons";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Badge, Brand, Confetti, MODE_EMOJI, MODE_LABEL } from "@/components/ui";
import { getMe } from "@/lib/participant";
import { getEventByCode } from "@/server/events";
import CheckinForm from "./checkin-form";

export async function generateMetadata({ params }: PageProps<"/e/[code]">): Promise<Metadata> {
  const event = await getEventByCode((await params).code);
  return { title: event ? `${event.name} 簽到` : "活動簽到" };
}

export default async function EntryPage({ params, searchParams }: PageProps<"/e/[code]">) {
  const { code } = await params;
  const event = await getEventByCode(code);
  if (!event) notFound();
  // 只允許導回本活動的攤位頁、現場報到頁或投票頁，避免被當成任意跳轉
  const rawNext = (await searchParams).next;
  const next =
    typeof rawNext === "string" && new RegExp(`^/e/${event.code}/(b/[a-z0-9]{4,16}|onsite|poll|quiz)$`).test(rawNext) ? rawNext : null;
  if (await getMe(event.id)) redirect(next ?? `/e/${event.code}/home`);

  const dateText = event.startsAt
    ? new Intl.DateTimeFormat("zh-TW", { month: "long", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Taipei" }).format(event.startsAt)
    : null;

  return (
    <main className="bg-dots relative min-h-dvh overflow-hidden" style={{ "--theme": event.themeColor } as React.CSSProperties}>
      <Confetti />
      <div className="relative mx-auto flex max-w-md flex-col gap-5 px-4 pb-10 pt-6">
        {event.mode === "forum" ? (
          <EventCover event={event} />
        ) : (
          <>
        <header className="flex items-center justify-between">
          <Brand />
          <Badge tone="white">
            {MODE_EMOJI[event.mode]} {MODE_LABEL[event.mode]}
          </Badge>
        </header>

        <section className="sticker relative overflow-hidden p-6 animate-rise" style={{ background: event.themeColor }}>
          <div className="absolute -right-6 -top-6 h-28 w-28 rounded-full border-[2.5px] border-ink bg-yellow" aria-hidden />
          <div className="absolute -bottom-8 right-10 h-16 w-16 rounded-full border-[2.5px] border-ink bg-white/90" aria-hidden />
          {event.logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={event.logoUrl} alt="" className="relative mb-3 h-10 w-auto rounded-lg bg-white p-1" />
          )}
          <p className="relative text-sm font-bold text-white/90">歡迎來到</p>
          <h1 className="relative mt-1 text-[28px] font-black leading-tight text-white [text-shadow:0_2px_0_rgb(43_33_64_/_0.35)]">
            {event.name}
          </h1>
          {event.tagline && <p className="relative mt-2 font-bold text-white/95">{event.tagline}</p>}
          <div className="relative mt-4 flex flex-wrap gap-2 text-sm">
            {dateText && <Badge tone="white">📅 {dateText}</Badge>}
            {event.venue && <Badge tone="white">📍 {event.venue}</Badge>}
          </div>
        </section>
          </>
        )}

        {next && event.status !== "ended" && (
          <p className="rounded-2xl border-[2.5px] border-ink bg-yellow-soft px-4 py-3 text-center font-bold">
            <E>🎟️ </E>先完成簽到，馬上帶你回到剛才的頁面！
          </p>
        )}

        {event.status === "ended" ? (
          <div className="sticker p-6 text-center text-lg font-bold">活動已結束，謝謝你的參與<E> 🎉</E></div>
        ) : (
          <CheckinForm
            code={event.code}
            fields={event.checkinFields}
            needsPassword={!!event.accessPasswordHash}
            next={next}
          />
        )}

        <p className="text-center text-xs leading-relaxed text-ink-soft">
          簽到資料僅用於本活動互動與抽獎，活動結束後由主辦單位依規定處理。
        </p>
      </div>
    </main>
  );
}
