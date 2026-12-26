import type { EventRow } from "@/server/events";
import { Icon } from "./icons";

const dateFmt = new Intl.DateTimeFormat("zh-TW", {
  year: "numeric",
  month: "long",
  day: "numeric",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "Asia/Taipei",
});

/** 研討會封面：像會議手冊封面，滿版主色，標題、時間、地點一眼看完 */
export function EventCover({ event, label }: { event: EventRow; label?: string }) {
  return (
    <section className="-mx-4 -mt-6 bg-(--accent) px-6 pb-7 pt-6 text-white sm:mx-0 sm:mt-0 sm:rounded-xl">
      <div className="flex min-h-9 items-center justify-between gap-4">
        {event.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={event.logoUrl} alt="" className="h-9 w-auto rounded bg-white p-1" />
        ) : (
          <span className="text-sm font-semibold text-white/80">HiLive</span>
        )}
        {label && <span className="text-sm font-semibold text-white/85">{label}</span>}
      </div>
      <h1 className="mt-10 text-[30px] font-bold leading-[1.3] [text-wrap:balance]">{event.name}</h1>
      {event.tagline && <p className="mt-2 text-base leading-relaxed text-white/85">{event.tagline}</p>}
      {(event.startsAt || event.venue) && (
        <ul className="mt-6 space-y-2 border-t border-white/25 pt-4 text-[15px]">
          {event.startsAt && (
            <li className="flex items-center gap-2.5 tabular-nums">
              <Icon name="calendar" size={18} />
              {dateFmt.format(event.startsAt)}
            </li>
          )}
          {event.venue && (
            <li className="flex items-center gap-2.5">
              <Icon name="pin" size={18} />
              {event.venue}
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
