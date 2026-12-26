import Link from "next/link";
import { Icon, type IconName } from "@/components/icons";
import type { EventRow } from "@/server/events";
import type { Me } from "@/lib/participant";
import { fmtSeq } from "@/lib/seq";

export type ProItem = { key: string; icon: IconName; title: string; desc: string; href: string; status?: string; live?: boolean };

const dateFmt = new Intl.DateTimeFormat("zh-TW", { month: "long", day: "numeric", weekday: "short", timeZone: "Asia/Taipei" });

/** 識別證：姓名最大，其次單位職稱，最下方是報到狀態與序號 */
export function NameBadge({ event, me }: { event: EventRow; me: Me }) {
  const name = me.fields.name || me.displayName;
  const sub = [me.fields.org, me.fields.title].filter(Boolean).join("・");
  const onsite = event.modules.onsite;
  const done = onsite ? !!me.verifiedAt : true;
  return (
    <section className="overflow-hidden rounded-xl border border-line bg-white" aria-label="我的識別證">
      <div className="bg-(--accent) px-5 pb-4 pt-3 text-white">
        {/* 識別證掛孔 */}
        <span className="mx-auto mb-3 block h-1.5 w-12 rounded-full bg-cream" aria-hidden />
        <p className="font-semibold leading-snug [text-wrap:balance]">{event.name}</p>
        {event.startsAt && (
          <p className="mt-1 text-sm text-white/85">
            {dateFmt.format(event.startsAt)}
            {event.venue && `・${event.venue}`}
          </p>
        )}
      </div>
      <div className="px-5 py-7 text-center">
        <h1 className="break-words text-[34px] font-bold leading-tight">{name}</h1>
        {sub && <p className="mt-2 text-ink-soft">{sub}</p>}
      </div>
      <dl className="grid grid-cols-2 divide-x divide-line border-t border-line text-center">
        <div className="px-3 py-3">
          <dt className="text-sm text-ink-soft">報到序號</dt>
          <dd className="mt-0.5 text-lg font-bold">{me.seq ? fmtSeq(me.seq) : "—"}</dd>
        </div>
        <div className="px-3 py-3">
          <dt className="text-sm text-ink-soft">狀態</dt>
          <dd className={`mt-0.5 flex items-center justify-center gap-1.5 text-lg font-bold ${done ? "text-mint" : ""}`}>
            {done && <Icon name="check" />}
            {onsite ? (me.verifiedAt ? "已報到" : "待現場報到") : "已簽到"}
          </dd>
        </div>
      </dl>
    </section>
  );
}

export function ProMenu({ items }: { items: ProItem[] }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby="games">
      <h2 id="games" className="mb-2 px-1 text-lg font-bold">
        會中互動
      </h2>
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white">
        {items.map((t) => (
          <li key={t.key}>
            <Link
              href={t.href}
              className="flex min-h-[72px] items-center gap-4 px-4 py-3 transition-colors hover:bg-cream focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--accent) active:bg-cream"
            >
              <span className="text-[26px] text-(--accent)">
                <Icon name={t.icon} size={26} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[17px] font-semibold">{t.title}</span>
                <span className="block text-sm text-ink-soft">{t.desc}</span>
              </span>
              {t.status && (
                <span className={`shrink-0 rounded-md px-2 py-0.5 text-sm font-semibold ${t.live ? "bg-(--accent) text-white" : "text-ink-soft"}`}>{t.status}</span>
              )}
              <Icon name="chevron" size={18} className="text-ink-soft" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
