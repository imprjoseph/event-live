import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cx } from "@/components/ui";
import { anonymizeNowAction, setRetentionAction } from "@/app/admin/retention-actions";
import { getEventRole, requireAdminPage, roleAtLeast } from "@/lib/auth";
import { retentionStatus, type RetentionStatus } from "@/lib/retention";
import { fmtDateTime } from "@/lib/tz";
import { getEventById } from "@/server/events";
import { AnonymizeForm, RetentionForm } from "./privacy-ui";

export const metadata: Metadata = { title: "資料保留" };

const CLEARED = [
  "報名名單（姓名、Email、電話等所有欄位）",
  "參與者的簽到欄位，暱稱改為「來賓 #序號」",
  "參與者手機上的登入狀態（全部登出）",
  "報到、領獎、抽獎紀錄上的工作人員姓名與取消原因",
  "操作紀錄中的來源 IP、參加者名稱與 Email",
  "尚未接受的成員邀請",
];

const KEPT = [
  "簽到人數、報到率與時間分布",
  "投票結果、問答排行榜（顯示為來賓 #序號）",
  "攤位參觀統計、抽獎與領獎數量",
  "活動設定、題目、獎項與攤位",
  "後台成員與操作紀錄（誰在何時做了什麼）",
];

/** 2027-03-05 22:30（不顯示秒） */
const fmt = (d: Date) => fmtDateTime(d).slice(0, 16);

function StatusCard({ s }: { s: RetentionStatus }) {
  const view = {
    done: { bg: "bg-mint-soft", emoji: "✅", title: "個資已清除", sub: s.kind === "done" ? `${fmt(s.at)} 清除，只保留統計數字` : "" },
    no_end: { bg: "bg-yellow-soft", emoji: "⏸️", title: "不會自動清除", sub: "這場活動沒有設定結束時間。請在活動控制台的「活動設定」填寫結束時間，或在下方手動清除。" },
    scheduled: {
      bg: s.kind === "scheduled" && s.warn ? "bg-yellow-soft" : "bg-white",
      emoji: s.kind === "scheduled" && s.warn ? "⏰" : "🗓️",
      title: s.kind === "scheduled" ? `還有 ${s.daysLeft} 天自動清除` : "",
      sub: s.kind === "scheduled" ? `預定 ${fmt(s.at)} 之後的第一次排程（每天 02:00）清除` : "",
    },
    due: { bg: "bg-pink-soft", emoji: "🧹", title: "已到保留期限", sub: s.kind === "due" ? `${fmt(s.at)} 到期，今晚 02:00 的排程會清除` : "" },
  }[s.kind];
  return (
    <section className={cx("sticker flex items-center gap-4 p-5", view.bg)} aria-live="polite">
      <span className="text-4xl" aria-hidden>
        {view.emoji}
      </span>
      <div>
        <p className="text-xl font-black">{view.title}</p>
        <p className="text-sm font-semibold text-ink-soft">{view.sub}</p>
      </div>
    </section>
  );
}

export default async function PrivacyPage({ params }: PageProps<"/admin/events/[id]/privacy">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = await requireAdminPage();
  const role = await getEventRole(admin, id);
  if (!roleAtLeast(role, "admin")) notFound();
  const event = await getEventById(id);
  if (!event) notFound();

  const status = retentionStatus(event, new Date());
  const isOwner = role === "owner";
  const done = status.kind === "done";

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/admin/events/${event.id}`} className="font-bold text-ink-soft hover:text-ink">
          ← 回活動控制台
        </Link>
        <h1 className="mt-3 text-3xl font-black">
          🔒 資料<span className="highlight">保留</span>
        </h1>
        <p className="mt-1 font-semibold text-ink-soft">{event.name}・活動結束一段時間後自動清除個資，只留下統計數字</p>
      </div>

      <StatusCard s={status} />

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section className="sticker p-5" aria-labelledby="cleared-h">
          <h2 id="cleared-h" className="text-lg font-black">
            🧹 {done ? "已清除" : "會清除"}
          </h2>
          <ul className="mt-3 space-y-2 text-sm font-semibold">
            {CLEARED.map((t) => (
              <li key={t} className="flex gap-2">
                <span aria-hidden>・</span>
                {t}
              </li>
            ))}
          </ul>
        </section>
        <section className="sticker p-5" aria-labelledby="kept-h">
          <h2 id="kept-h" className="text-lg font-black">
            📊 會保留
          </h2>
          <ul className="mt-3 space-y-2 text-sm font-semibold">
            {KEPT.map((t) => (
              <li key={t} className="flex gap-2">
                <span aria-hidden>・</span>
                {t}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs font-semibold text-ink-soft">成果報表在清除後仍可開啟。需要個資明細（出席名單、得獎名單）請在清除前下載 CSV。</p>
        </section>
      </div>

      {!done && (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <section className="sticker p-5" aria-labelledby="days-h">
            <h2 id="days-h" className="text-lg font-black">
              保留天數
            </h2>
            <p className="mt-1 text-sm font-semibold text-ink-soft">
              目前：活動結束後 <span className="font-display">{event.retentionDays}</span> 天
            </p>
            <div className="mt-4">
              {isOwner ? (
                <RetentionForm action={setRetentionAction.bind(null, event.id)} days={event.retentionDays} />
              ) : (
                <p className="text-sm font-semibold text-ink-soft">只有活動擁有者可以調整保留天數或立即清除。</p>
              )}
            </div>
          </section>
          {isOwner && (
            <section className="sticker border-pink p-5" aria-labelledby="now-h">
              <h2 id="now-h" className="text-lg font-black">
                立即清除
              </h2>
              <p className="mt-1 text-sm font-semibold text-ink-soft">活動已結束、報表與名單都處理完了，不想等到期限？可以現在就清除。</p>
              <div className="mt-4">
                <AnonymizeForm action={anonymizeNowAction.bind(null, event.id)} code={event.code} />
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
