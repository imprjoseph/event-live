import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, MODE_EMOJI, MODE_LABEL } from "@/components/ui";
import EventForm from "@/components/admin/event-form";
import { getEventRole, requireAdminPage, roleAtLeast } from "@/lib/auth";
import { qrSvg } from "@/lib/qr";
import { baseUrl } from "@/lib/url";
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
  const joinUrl = `${base}/e/${event.code}`;
  const screenUrl = `${base}/screen/${event.code}?t=${event.screenToken}`;
  const qr = await qrSvg(joinUrl);
  const canEdit = roleAtLeast(role, "admin");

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

      <LiveStats code={event.code} token={event.screenToken} initialCount={count} initialOnline={online} initialRecent={recent} />

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <section className="sticker p-6">
          <h2 className="text-xl font-black">
            🎛️ 主持人<span className="highlight">控制台</span>
          </h2>
          <p className="mt-1 text-sm font-semibold text-ink-soft">點選即切換大螢幕畫面，參與者手機也會同步收到通知</p>
          <ControlConsole eventId={event.id} scene={state.scene} />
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
                hasPassword: !!event.accessPasswordHash,
                status: event.status,
              }}
            />
          </div>
        </details>
      )}
    </div>
  );
}
