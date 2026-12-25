import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, MODE_EMOJI, MODE_LABEL } from "@/components/ui";
import EventForm from "@/components/admin/event-form";
import { getEventRole, requireAdminPage, roleAtLeast } from "@/lib/auth";
import { qrSvg } from "@/lib/qr";
import { checkinOptionsOf } from "@/lib/checkin-fields";
import { retentionStatus } from "@/lib/retention";
import { baseUrl } from "@/lib/url";
import { boothSummary, effectiveGoal, listBooths } from "@/server/booths";
import { checkinFieldsUsage, fieldsLockedReason } from "@/server/checkin-fields";
import { listPrizes } from "@/server/draw";
import { listPolls, pollStatus } from "@/server/polls";
import { listQuestions, quizStatus } from "@/server/quiz";
import { checkinCount, getEventById, getState, onlineCount, recentCheckins } from "@/server/events";
import { rotateScreenTokenAction, updateEventAction } from "../../../actions";
import ControlConsole from "./control-console";
import LiveStats from "./live-stats";
import CopyButton from "./copy-button";

export const metadata: Metadata = { title: "活動控制台" };

function localInput(d: Date | null) {
  if (!d) return "";
  // 以 +08:00 呈現 datetime-local 的預設值
  const offset = (process.env.EVENT_TZ_OFFSET ?? "+08:00").match(/([+-])(\d{2}):(\d{2})/);
  const mins = offset ? (offset[1] === "-" ? -1 : 1) * (Number(offset[2]) * 60 + Number(offset[3])) : 480;
  return new Date(d.getTime() + mins * 60_000).toISOString().slice(0, 16);
}

export default async function EventDetailPage({ params }: PageProps<"/admin/events/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = await requireAdminPage();
  const role = await getEventRole(admin, id);
  const event = role ? await getEventById(id) : null;
  if (!event) notFound();

  const [state, count, online, recent, base] = await Promise.all([
    getState(event.id),
    checkinCount(event.id),
    onlineCount(event.id),
    recentCheckins(event.id, 12),
    baseUrl(),
  ]);
  const booths = event.boothsEnabled ? await listBooths(event.id) : [];
  const boothStats = event.boothsEnabled ? await boothSummary(event.id, effectiveGoal(event.stampGoal, booths.length)) : null;
  const [prizeList, pollList, quizList] = await Promise.all([
    event.modules.draw ? listPrizes(event.id) : [],
    event.modules.poll ? listPolls(event.id) : [],
    event.modules.quiz ? listQuestions(event.id) : [],
  ]);
  const prizeTotals = prizeList.reduce((a, p) => ({ qty: a.qty + p.quantity, won: a.won + p.won, claimed: a.claimed + p.claimed }), { qty: 0, won: 0, claimed: 0 });
  const joinUrl = `${base}/e/${event.code}`;
  const screenUrl = `${base}/screen/${event.code}?t=${event.screenToken}`;
  const qr = await qrSvg(joinUrl);
  const canEdit = roleAtLeast(role, "admin");
  const checkinLocked = canEdit ? fieldsLockedReason(await checkinFieldsUsage(event.id)) : null;
  const retention = retentionStatus(event, new Date());
  const retentionDesc = {
    done: "個資已清除，只保留統計",
    no_end: "未設定結束時間，不會自動清除",
    scheduled: retention.kind === "scheduled" ? `活動結束 ${event.retentionDays} 天後清除個資・還有 ${retention.daysLeft} 天` : "",
    due: "已到期，今晚排程清除個資",
  }[retention.kind];

  return (
    <div className="space-y-8">
      <div>
        <Link href="/admin" className="font-bold text-ink-soft hover:text-ink">
          ← 回活動列表
        </Link>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="white">
                {MODE_EMOJI[event.mode]} {MODE_LABEL[event.mode]}
              </Badge>
              <Badge tone={event.status === "live" ? "mint" : event.status === "ended" ? "pink" : "white"}>
                {event.status === "live" ? "進行中" : event.status === "ended" ? "已結束" : "草稿"}
              </Badge>
            </div>
            <h1 className="mt-2 text-3xl font-black">{event.name}</h1>
          </div>
          <div className="flex flex-wrap gap-3">
            <a href={screenUrl} target="_blank" rel="noreferrer" className="btn bg-ink text-white">
              📺 開啟大螢幕
            </a>
            <a href={joinUrl} target="_blank" rel="noreferrer" className="btn bg-white">
              📱 手機入口
            </a>
          </div>
        </div>
      </div>

      {canEdit && (retention.kind === "due" || (retention.kind === "scheduled" && retention.warn)) && (
        <Link href={`/admin/events/${event.id}/privacy`} className="sticker focus-ring flex items-center gap-3 bg-yellow-soft p-4 font-bold">
          <span className="text-2xl" aria-hidden>
            ⏰
          </span>
          <span>
            {retention.kind === "due" ? "這場活動已到資料保留期限，今晚 02:00 會清除個資。" : `${retention.daysLeft} 天後將自動清除這場活動的個資。`}
            <span className="text-ink-soft">需要出席或得獎名單請先下載 →</span>
          </span>
        </Link>
      )}
      {retention.kind === "done" && (
        <p className="sticker bg-mint-soft p-4 text-sm font-bold">✅ 這場活動的個資已清除，不再接受簽到與報名匯入；統計與報表仍可查看。</p>
      )}

      <LiveStats code={event.code} token={event.screenToken} initialCount={count} initialOnline={online} initialRecent={recent} />

      {
        <div className="grid gap-4 md:grid-cols-3">
          {boothStats && (
            <ModuleCard
              href={`/admin/events/${event.id}/booths`}
              emoji="🎪"
              title="攤位集章"
              desc={booths.length ? `${booths.length} 攤・參觀 ${boothStats.totalStamps} 人次・集滿 ${boothStats.completed} 人` : "尚未建立攤位，點此新增"}
              bg="bg-mint-soft"
            />
          )}
          {event.modules.poll && (
            <ModuleCard
              href={`/admin/events/${event.id}/polls`}
              emoji="🗳️"
              title="即時投票"
              desc={pollList.length ? `${pollList.length} 題・${pollList.filter((p) => pollStatus(p) === "open").length} 題投票中` : "尚未建立題目，點此新增"}
              bg="bg-sky-soft"
            />
          )}
          {event.modules.quiz && (
            <ModuleCard
              href={`/admin/events/${event.id}/quiz`}
              emoji="🧠"
              title="搶答問答"
              desc={
                quizList.length
                  ? `${quizList.length} 題・已公布 ${quizList.filter((q) => q.status === "revealed").length} 題${quizList.some((q) => ["open", "ready"].includes(quizStatus(q))) ? "・作答中" : ""}`
                  : "尚未建立題目，點此新增"
              }
              bg="bg-grape-soft"
            />
          )}
          {event.modules.draw && (
            <ModuleCard
              href={`/admin/events/${event.id}/draw`}
              emoji="🎁"
              title="抽獎"
              desc={prizeList.length ? `${prizeList.length} 個獎項・已抽 ${prizeTotals.won}/${prizeTotals.qty}・已領 ${prizeTotals.claimed}` : "尚未建立獎項，點此新增"}
              bg="bg-yellow-soft"
            />
          )}
          {event.modules.onsite && (
            <ModuleCard
              href={`/admin/events/${event.id}/onsite`}
              emoji="📍"
              title="現場自助報到"
              desc="報到碼、會場 QR、報到碼看板與出席名單"
              bg="bg-pink-soft"
            />
          )}
          {event.modules.reg && roleAtLeast(role, "admin") && (
            <ModuleCard
              href={`/admin/events/${event.id}/registrations`}
              emoji="📝"
              title="報名名單與會前提醒"
              desc="同步 Google 試算表、寄送含個人 QR 的提醒信"
              bg="bg-grape-soft"
            />
          )}
          {event.modules.desk && (
            <ModuleCard
              href={`/admin/events/${event.id}/desk`}
              emoji="📋"
              title="報到／領獎台"
              desc="平板掃描參加者 QR，核對報到與發放獎品"
              bg="bg-sky-soft"
            />
          )}
          {roleAtLeast(role, "host") && (
            <ModuleCard href={`/admin/events/${event.id}/report`} emoji="📊" title="活動成果報表" desc="簽到分布、各模組參與數字，可列印與下載明細" bg="bg-white" />
          )}
          {canEdit && <ModuleCard href={`/admin/events/${event.id}/members`} emoji="👥" title="成員與權限" desc="邀請同事、指派主持人與工作人員" bg="bg-white" />}
          {canEdit && <ModuleCard href={`/admin/events/${event.id}/privacy`} emoji="🔒" title="資料保留" desc={retentionDesc} bg="bg-white" />}
          {canEdit && <ModuleCard href={`/admin/events/${event.id}/audit`} emoji="🧾" title="操作紀錄" desc="誰在什麼時候做了什麼：出題、抽獎、匯出、設定" bg="bg-white" />}
        </div>
      }

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <section className="sticker p-6">
          <h2 className="text-xl font-black">
            🎛️ 主持人<span className="highlight">控制台</span>
          </h2>
          <p className="mt-1 text-sm font-semibold text-ink-soft">點選即切換大螢幕畫面，參與者手機也會同步收到通知</p>
          <ControlConsole eventId={event.id} scene={state.scene} boothsEnabled={event.boothsEnabled} quizEnabled={event.modules.quiz} />
        </section>

        <section className="sticker flex flex-col items-center p-6 text-center">
          <h2 className="self-start text-xl font-black">📱 簽到 QR Code</h2>
          <div className="mt-4 w-56 rounded-3xl border-[2.5px] border-ink bg-white p-3 [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: qr }} />
          <p className="mt-3 break-all font-display text-sm text-ink-soft">{joinUrl}</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <CopyButton text={joinUrl} label="複製網址" />
            <a
              className="btn bg-yellow !min-h-10 !px-4 !text-sm"
              download={`${event.code}-qrcode.svg`}
              href={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr)}`}
            >
              下載 QR
            </a>
          </div>
        </section>
      </div>

      <section className="sticker p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-black">📺 大螢幕連結</h2>
          <div className="flex gap-2">
            <CopyButton text={screenUrl} label="複製連結" />
            {canEdit && (
              <form action={rotateScreenTokenAction.bind(null, event.id)}>
                <button className="btn bg-white !min-h-10 !px-4 !text-sm" type="submit">
                  重新產生
                </button>
              </form>
            )}
          </div>
        </div>
        <p className="mt-2 text-sm font-semibold text-ink-soft">
          此連結含唯讀金鑰，只給現場播放電腦使用；外流時請按「重新產生」讓舊連結失效。
        </p>
      </section>

      {canEdit && (
        <details className="sticker group p-6">
          <summary className="cursor-pointer list-none text-xl font-black">
            ⚙️ 活動設定 <span className="text-sm font-bold text-ink-soft group-open:hidden">（點擊展開）</span>
          </summary>
          <div className="mt-6">
            <EventForm
              action={updateEventAction.bind(null, event.id)}
              defaults={{
                name: event.name,
                tagline: event.tagline,
                code: event.code,
                mode: event.mode,
                venue: event.venue,
                startsAt: localInput(event.startsAt),
                endsAt: localInput(event.endsAt),
                themeColor: event.themeColor,
                logoUrl: event.logoUrl ?? "",
                stampGoal: event.stampGoal,
                boothsEnabled: event.boothsEnabled,
                modules: event.modules,
                hasPassword: !!event.accessPasswordHash,
                status: event.status,
                checkin: checkinOptionsOf(event.checkinFields),
                checkinLocked,
              }}
            />
          </div>
        </details>
      )}
    </div>
  );
}

function ModuleCard({ href, emoji, title, desc, bg }: { href: string; emoji: string; title: string; desc: string; bg: string }) {
  return (
    <Link href={href} className={`sticker focus-ring flex items-center gap-4 p-5 transition-transform hover:-translate-y-0.5 ${bg}`}>
      <span className="text-4xl" aria-hidden>
        {emoji}
      </span>
      <span className="min-w-0">
        <span className="block text-xl font-black">{title} →</span>
        <span className="text-sm font-semibold text-ink-soft">{desc}</span>
      </span>
    </Link>
  );
}
