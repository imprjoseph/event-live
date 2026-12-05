import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, MODE_EMOJI, MODE_LABEL, cx } from "@/components/ui";
import { getEventRole, requireAdminPage, roleAtLeast } from "@/lib/auth";
import { fmtDateTime, fmtDay, fmtTime } from "@/lib/tz";
import { getEventById } from "@/server/events";
import { KIND_LABEL } from "@/server/polls";
import { eventReport, type TimelineBucket } from "@/server/report";
import PrintButton from "../booths/print/print-button";

export const metadata: Metadata = { title: "活動報表" };

const MEDAL = ["🥇", "🥈", "🥉"];
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");
const n = (v: number) => v.toLocaleString("zh-TW");

export default async function ReportPage({ params }: PageProps<"/admin/events/[id]/report">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = await requireAdminPage();
  const role = await getEventRole(admin, id);
  if (!roleAtLeast(role, "host")) notFound();
  const event = await getEventById(id);
  if (!event) notFound();
  const isAdmin = roleAtLeast(role, "admin");
  const r = await eventReport(event);
  const { people } = r;

  const exports = [
    { href: "attendance.csv", label: "出席名單", show: isAdmin && (event.modules.onsite || event.modules.desk) },
    { href: "polls.csv", label: "投票結果", show: r.polls.length > 0 },
    { href: "quiz.csv", label: "問答排行榜", show: !!r.quiz?.players },
    { href: "booths.csv", label: "攤位參觀統計", show: !!r.booths },
    { href: "draw.csv", label: "抽獎報表", show: isAdmin && !!r.draw?.won },
    { href: "audit.csv", label: "操作紀錄", show: isAdmin },
  ].filter((e) => e.show);

  return (
    <div className="space-y-8 print:space-y-5">
      <div>
        <Link href={`/admin/events/${event.id}`} className="font-bold text-ink-soft hover:text-ink print:hidden">
          ← 回活動控制台
        </Link>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex flex-wrap gap-2">
              <Badge tone="white">
                {MODE_EMOJI[event.mode]} {MODE_LABEL[event.mode]}
              </Badge>
              {event.startsAt && <Badge tone="white">📅 {fmtDateTime(event.startsAt).slice(0, 16)}</Badge>}
              {event.venue && <Badge tone="white">📍 {event.venue}</Badge>}
            </div>
            <h1 className="mt-2 text-3xl font-black">
              📊 活動<span className="highlight">成果報表</span>
            </h1>
            <p className="mt-1 font-semibold text-ink-soft">
              {event.name}・統計至 {fmtDateTime(r.generatedAt)}
            </p>
          </div>
          <div className="print:hidden">
            <PrintButton />
          </div>
        </div>
      </div>

      <section className="grid grid-cols-2 gap-4 md:grid-cols-4" aria-label="重點數字">
        {r.reg && <Kpi label="報名人數" value={n(r.reg.total)} sub={`簽到 ${n(r.reg.checkedIn)}・出席率 ${pct(r.reg.checkedIn, r.reg.total)}`} bg="bg-grape-soft" />}
        <Kpi label="簽到人數" value={n(people.registered)} sub={r.peak?.n ? `尖峰 ${fmtTime(new Date(r.peak.at))}–${fmtTime(new Date(r.peak.at + r.timeline.minutes * 60_000))}・${n(r.peak.n)} 人` : "尚無簽到"} bg="bg-pink-soft" />
        {(event.modules.onsite || event.modules.desk) && (
          <Kpi label="現場核對報到" value={n(people.verified)} sub={`自助 ${n(people.self)}・工作人員 ${n(people.staff)}`} bg="bg-sky-soft" />
        )}
        <Kpi label="參與互動" value={n(r.engaged)} sub={`占簽到 ${pct(r.engaged, people.registered)}（投票、問答或集章）`} bg="bg-mint-soft" />
      </section>

      <section className="sticker space-y-4 p-6 print:break-inside-avoid">
        <h2 className="text-xl font-black">🕒 簽到時間分布</h2>
        {r.timeline.buckets.length === 0 ? (
          <p className="font-semibold text-ink-soft">還沒有人簽到。</p>
        ) : (
          <Timeline buckets={r.timeline.buckets} minutes={r.timeline.minutes} />
        )}
      </section>

      {r.polls.length > 0 && (
        <section className="sticker space-y-3 p-6 print:break-inside-avoid">
          <h2 className="text-xl font-black">🗳️ 即時投票</h2>
          <Table head={["題目", "類型", "投票人數", "參與率", "最多人選／平均分數"]}>
            {r.polls.map((p) => (
              <tr key={p.id}>
                <Td strong>{p.title}</Td>
                <Td>{KIND_LABEL[p.kind]}</Td>
                <Td num>{n(p.votes)}</Td>
                <Td num>{pct(p.votes, people.registered)}</Td>
                <Td>{p.kind === "rating" ? (p.avg !== null ? `⭐ ${p.avg} / 5` : "—") : p.top ? `${p.top.label}（${n(p.top.n)}）` : "—"}</Td>
              </tr>
            ))}
          </Table>
        </section>
      )}

      {r.quiz && r.quiz.questions.length > 0 && (
        <section className="sticker space-y-4 p-6 print:break-inside-avoid">
          <h2 className="text-xl font-black">
            🧠 搶答問答 <span className="ml-1 text-sm font-bold text-ink-soft">{r.quiz.players} 人上榜・已公布 {r.quiz.revealed} 題</span>
          </h2>
          {r.quiz.top.length > 0 && (
            <ol className="flex flex-wrap gap-3">
              {r.quiz.top.map((p) => (
                <li key={p.id} className="flex items-center gap-2 rounded-2xl border-2 border-ink bg-yellow-soft px-3 py-2 font-black">
                  <span className="text-xl">{MEDAL[p.rank - 1] ?? p.rank}</span>
                  <span aria-hidden>{p.avatar}</span>
                  {p.name}
                  <span className="font-display text-ink-soft">{n(p.score)}</span>
                </li>
              ))}
            </ol>
          )}
          <Table head={["題目", "作答人數", "答對人數", "答對率"]}>
            {r.quiz.questions.map((q) => (
              <tr key={q.id}>
                <Td strong>{q.prompt}</Td>
                <Td num>{n(q.answers)}</Td>
                <Td num>{q.revealed ? n(q.correct) : "未公布"}</Td>
                <Td num>{q.revealed ? pct(q.correct, q.answers) : "—"}</Td>
              </tr>
            ))}
          </Table>
        </section>
      )}

      {r.booths && (
        <section className="sticker space-y-4 p-6 print:break-inside-avoid">
          <h2 className="text-xl font-black">
            🎪 攤位集章{" "}
            <span className="ml-1 text-sm font-bold text-ink-soft">
              參觀 {n(r.booths.totalStamps)} 人次・{n(r.booths.visitors)} 人參與・集滿 {r.booths.goal} 章 {n(r.booths.completed)} 人
            </span>
          </h2>
          <ul className="space-y-2">
            {r.booths.booths.map((b, i) => {
              const max = Math.max(1, r.booths!.booths[0]?.visits ?? 1);
              return (
                <li key={b.id} className="grid grid-cols-[2rem_minmax(0,12rem)_1fr_3.5rem] items-center gap-3 font-bold">
                  <span className="text-center text-ink-soft">{i + 1}</span>
                  <span className="truncate">
                    {b.emoji} {b.name}
                  </span>
                  <span className="h-4 overflow-hidden rounded-full bg-ink/5" aria-hidden>
                    <span className="block h-full rounded-full bg-mint" style={{ width: `${(b.visits / max) * 100}%` }} />
                  </span>
                  <span className="text-right font-display tabular-nums">{n(b.visits)}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {r.draw && (
        <section className="sticker space-y-3 p-6 print:break-inside-avoid">
          <h2 className="text-xl font-black">
            🎁 抽獎{" "}
            <span className="ml-1 text-sm font-bold text-ink-soft">
              已抽 {n(r.draw.won)} / {n(r.draw.quantity)}・已領 {n(r.draw.claimed)}・未領 {n(r.draw.won - r.draw.claimed)}
            </span>
          </h2>
          <Table head={["獎項", "名額", "得獎", "已領", "取消資格"]}>
            {r.draw.prizes.map((p) => (
              <tr key={p.id}>
                <Td strong>
                  {p.emoji} {p.name}
                </Td>
                <Td num>{n(p.quantity)}</Td>
                <Td num>{n(p.won)}</Td>
                <Td num>{n(p.claimed)}</Td>
                <Td num>{p.revoked ? n(p.revoked) : "—"}</Td>
              </tr>
            ))}
          </Table>
        </section>
      )}

      {exports.length > 0 && (
        <section className="sticker space-y-3 p-6 print:hidden">
          <h2 className="text-xl font-black">⬇️ 下載明細（CSV，可用 Excel 開啟）</h2>
          <div className="flex flex-wrap gap-3">
            {exports.map((e) => (
              <a key={e.href} href={`/api/admin/events/${event.id}/${e.href}`} className="btn bg-white !min-h-10 !px-4 !text-sm">
                {e.label}
              </a>
            ))}
          </div>
          <p className="text-sm font-semibold text-ink-soft">每次下載都會記錄在操作紀錄中。出席名單與抽獎報表含個人資料，只有活動管理者可以下載。</p>
        </section>
      )}
    </div>
  );
}

function Kpi({ label, value, sub, bg }: { label: string; value: string; sub: string; bg: string }) {
  return (
    <div className={cx("sticker p-5 print:break-inside-avoid", bg)}>
      <p className="text-sm font-black text-ink-soft">{label}</p>
      <p className="mt-1 font-display text-4xl font-bold leading-none">{value}</p>
      <p className="mt-2 text-xs font-bold text-ink-soft">{sub}</p>
    </div>
  );
}

function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-left text-sm">
        <thead className="border-b-2 border-ink text-xs font-black text-ink-soft">
          <tr>
            {head.map((h, i) => (
              <th key={h} className={cx("px-2 py-2", i > 0 && "text-right")}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&>tr]:border-b [&>tr]:border-ink/10 [&>tr:last-child]:border-0">{children}</tbody>
      </table>
    </div>
  );
}

function Td({ children, num, strong }: { children: React.ReactNode; num?: boolean; strong?: boolean }) {
  return <td className={cx("px-2 py-2", strong ? "font-black" : "text-right font-bold", num && "font-display tabular-nums")}>{children}</td>;
}

/** 單一數列長條圖：每根長條有 hover 提示，另附可展開的表格供讀屏與列印 */
function Timeline({ buckets, minutes }: { buckets: TimelineBucket[]; minutes: number }) {
  const max = Math.max(...buckets.map((b) => b.n), 1);
  const multiDay = fmtDay(new Date(buckets[0].at)) !== fmtDay(new Date(buckets[buckets.length - 1].at));
  const label = (at: number) => (multiDay || minutes >= 1440 ? `${fmtDay(new Date(at))} ` : "") + (minutes >= 1440 ? "" : fmtTime(new Date(at)));
  const every = Math.ceil(buckets.length / 8);
  const ticks = [0, Math.round(max / 2), max].filter((v, i, a) => a.indexOf(v) === i);
  return (
    <div className="space-y-3">
      <p className="text-sm font-bold text-ink-soft">每 {minutes >= 60 ? `${minutes / 60} 小時` : `${minutes} 分鐘`}簽到人數</p>
      <div className="grid grid-cols-[2.5rem_1fr] gap-2">
        <div className="relative h-48 text-right font-display text-xs text-ink-soft" aria-hidden>
          {ticks.map((t) => (
            <span key={t} className="absolute right-0 -translate-y-1/2" style={{ bottom: `calc(${(t / max) * 100}% - 0.5rem)` }}>
              {t}
            </span>
          ))}
        </div>
        <div>
          <div className="relative flex h-48 items-end gap-[2px] border-b-2 border-ink" role="img" aria-label={`簽到時間分布，共 ${buckets.length} 個區間，最多 ${max} 人`}>
            {[0.5, 1].map((f) => (
              <span key={f} className="pointer-events-none absolute inset-x-0 border-t border-dashed border-ink/10" style={{ bottom: `${f * 100}%` }} aria-hidden />
            ))}
            {buckets.map((b) => (
              <div key={b.at} className="group relative flex h-full max-w-12 flex-1 items-end" title={`${label(b.at)}　${b.n} 人`}>
                <div
                  className="w-full rounded-t-[4px] bg-pink transition-colors group-hover:bg-grape"
                  style={{ height: b.n ? `max(${(b.n / max) * 100}%, 3px)` : 0 }}
                />
                <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-lg border-2 border-ink bg-white px-2 py-0.5 text-xs font-black shadow group-hover:block">
                  {label(b.at)}・{b.n} 人
                </span>
              </div>
            ))}
          </div>
          <div className="mt-1 flex gap-[2px] font-display text-[11px] text-ink-soft" aria-hidden>
            {buckets.map((b, i) => (
              <span key={b.at} className="max-w-12 flex-1 overflow-visible whitespace-nowrap">
                {i % every === 0 ? label(b.at) : ""}
              </span>
            ))}
          </div>
        </div>
      </div>
      <details className="text-sm print:hidden">
        <summary className="cursor-pointer font-bold text-ink-soft hover:text-ink">以表格檢視</summary>
        <table className="mt-2 w-full max-w-sm text-left">
          <thead className="text-xs font-black text-ink-soft">
            <tr>
              <th className="py-1">時間</th>
              <th className="py-1 text-right">簽到人數</th>
            </tr>
          </thead>
          <tbody>
            {buckets.map((b) => (
              <tr key={b.at} className="border-t border-ink/10">
                <td className="py-1 font-display">{label(b.at)}</td>
                <td className="py-1 text-right font-display">{b.n}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
