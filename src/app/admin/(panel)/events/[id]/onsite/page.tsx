import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, MODE_LABEL } from "@/components/ui";
import { getEventRole, requireAdminPage, roleAtLeast } from "@/lib/auth";
import { idHint } from "@/lib/mask";
import { fmtSeq } from "@/lib/seq";
import { qrSvg } from "@/lib/qr";
import { baseUrl } from "@/lib/url";
import { getEventById } from "@/server/events";
import { SELF_CHECKIN, onsiteStats, recentOnsite } from "@/server/onsite";
import { regenerateOnsiteCodeAction, setOnsiteRotatingAction } from "@/app/admin/onsite-actions";
import CopyButton from "../copy-button";
import { AutoRefresh, ConfirmSubmit } from "../booths/client-bits";
import { LiveCode } from "./live-code";

export const metadata: Metadata = { title: "現場報到" };

const timeFmt = new Intl.DateTimeFormat("zh-TW", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Asia/Taipei", hour12: false });

export default async function OnsitePage({ params }: PageProps<"/admin/events/[id]/onsite">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = await requireAdminPage();
  const role = await getEventRole(admin, id);
  const event = role ? await getEventById(id) : null;
  if (!event) notFound();
  const canOperate = roleAtLeast(role, "host");
  const canExport = roleAtLeast(role, "admin");

  if (!event.modules.onsite) {
    return (
      <div className="space-y-6">
        <Link href={`/admin/events/${event.id}`} className="font-bold text-ink-soft hover:text-ink">
          ← 回活動控制台
        </Link>
        <div className="sticker p-8 text-center">
          <p className="text-5xl">📍</p>
          <h1 className="mt-3 text-2xl font-black">此活動未開啟「現場自助報到」</h1>
          <p className="mt-2 font-semibold text-ink-soft">請到活動設定的「活動模組」勾選後再回來。</p>
        </div>
      </div>
    );
  }

  const base = await baseUrl();
  const url = `${base}/e/${event.code}/onsite`;
  const [stats, recent, qr] = await Promise.all([onsiteStats(event.id), recentOnsite(event.id, 15), qrSvg(url)]);
  const rate = stats.registered ? Math.round((stats.verified / stats.registered) * 100) : 0;

  return (
    <div className="space-y-8">
      <AutoRefresh seconds={10} />
      <div>
        <Link href={`/admin/events/${event.id}`} className="font-bold text-ink-soft hover:text-ink">
          ← 回活動控制台
        </Link>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
          <div>
            <Badge tone="white">{MODE_LABEL[event.mode]}</Badge>
            <h1 className="mt-2 text-3xl font-black">
              📍 現場<span className="highlight">報到</span>
            </h1>
            <p className="mt-1 font-semibold text-ink-soft">{event.name}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <a href={`/admin/events/${event.id}/onsite/print`} target="_blank" rel="noreferrer" className="btn bg-white">
              🖨️ 列印報到 QR
            </a>
            <a href={`/admin/events/${event.id}/onsite/board`} target="_blank" rel="noreferrer" className="btn bg-ink text-white">
              🖥️ 開啟報到碼看板
            </a>
            {canExport && (
              <a href={`/api/admin/events/${event.id}/attendance.csv`} className="btn bg-mint text-white">
                ⬇️ 出席名單 CSV
              </a>
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        <Stat label="已簽到" value={stats.registered} bg="bg-white" />
        <Stat label="現場報到" value={stats.verified} sub={`出席率 ${rate}%`} bg="bg-mint-soft" />
        <Stat label="自助／櫃台" value={`${stats.self}／${stats.staff}`} bg="bg-sky-soft" />
        <Stat label="尚未到場" value={stats.absent} bg="bg-pink-soft" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="sticker space-y-5 p-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-black">🔢 報到碼</h2>
            <Badge tone={event.onsiteRotating ? "pink" : "white"}>{event.onsiteRotating ? "每 60 秒更換" : "固定碼"}</Badge>
          </div>
          <LiveCode eventId={event.id} />
          <p className="text-sm font-semibold text-ink-soft">
            {event.onsiteRotating
              ? "動態碼只顯示在大螢幕「簽到牆」與報到碼看板，拍照傳到場外也會在 2 分鐘內失效，最適合需要嚴格出席認證的場合。"
              : "固定碼可由主持人口頭宣布或寫在會場看板。若碼外流，按「重新產生」即可讓舊碼失效。"}
          </p>
          {canOperate && (
            <div className="flex flex-wrap gap-3 border-t-2 border-dashed border-ink/20 pt-4">
              <form action={setOnsiteRotatingAction.bind(null, event.id)}>
                {!event.onsiteRotating && <input type="hidden" name="rotating" value="on" />}
                <button type="submit" className="btn bg-white">
                  {event.onsiteRotating ? "改用固定碼" : "改用動態碼（每分鐘更換）"}
                </button>
              </form>
              <form action={regenerateOnsiteCodeAction.bind(null, event.id)}>
                <ConfirmSubmit message="重新產生後，舊的報到碼會立即失效。確定嗎？" className="btn bg-yellow">
                  🔄 重新產生
                </ConfirmSubmit>
              </form>
            </div>
          )}
        </section>

        <section className="sticker flex flex-col items-center gap-4 p-6 text-center">
          <h2 className="self-start text-xl font-black">📱 會場報到 QR</h2>
          <div className="w-56 rounded-3xl border-[2.5px] border-ink bg-white p-3 [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: qr }} />
          <div className="flex w-full items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-xl bg-cream px-3 py-2 text-left text-sm font-bold">{url}</code>
            <CopyButton text={url} label="複製" />
          </div>
          <p className="text-sm font-semibold text-ink-soft">
            QR 只帶活動網址，不含報到碼。大螢幕簽到牆的 QR 也會自動改為這個網址，並在旁邊顯示報到碼。
          </p>
        </section>
      </div>

      <section className="sticker p-6">
        <h2 className="text-xl font-black">🕒 最新報到</h2>
        {recent.length === 0 ? (
          <p className="mt-3 font-semibold text-ink-soft">還沒有人完成現場報到。</p>
        ) : (
          <ul className="mt-3 divide-y-2 divide-dashed divide-ink/15">
            {recent.map((r) => (
              <li key={r.id} className="flex items-center gap-3 py-2">
                <span className="w-16 shrink-0 font-display text-sm font-bold text-ink-soft">{fmtSeq(r.seq)}</span>
                <span className="text-2xl">{r.avatar}</span>
                <span className="min-w-0 flex-1 truncate font-bold">
                  {r.fields.name ?? r.displayName}
                  <span className="ml-2 text-sm font-semibold text-ink-soft">{idHint(r.fields)}</span>
                </span>
                <Badge tone={r.verifiedBy === SELF_CHECKIN ? "sky" : "white"}>{r.verifiedBy === SELF_CHECKIN ? "自助" : `櫃台・${r.verifiedBy}`}</Badge>
                <span className="font-display text-sm text-ink-soft">{r.verifiedAt ? timeFmt.format(r.verifiedAt) : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value, sub, bg }: { label: string; value: number | string; sub?: string; bg: string }) {
  return (
    <div className={`sticker p-5 ${bg}`}>
      <p className="text-sm font-bold text-ink-soft">{label}</p>
      <p className="mt-1 font-display text-4xl font-bold">{value}</p>
      {sub && <p className="mt-1 text-sm font-bold text-ink-soft">{sub}</p>}
    </div>
  );
}
