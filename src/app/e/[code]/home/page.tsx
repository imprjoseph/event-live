import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Avatar, Badge, Brand, Confetti } from "@/components/ui";
import { avatarBg } from "@/lib/avatars";
import { getMe } from "@/lib/participant";
import { fmtSeq } from "@/lib/seq";
import { getEventByCode, getState } from "@/server/events";
import { effectiveGoal, listBooths, myStampBoothIds } from "@/server/booths";
import { myWinCount } from "@/server/draw";
import { openPollCount } from "@/server/polls";
import { quizLive } from "@/server/quiz";
import Link from "next/link";
import LiveBanner from "./live-banner";

export const metadata: Metadata = { title: "活動首頁" };

const TILES = [
  { key: "poll", emoji: "🗳️", title: "即時投票", desc: "選出你心中的第一名", bg: "bg-sky-soft" },
  { key: "quiz", emoji: "🧠", title: "搶答問答", desc: "答對又快分數最高", bg: "bg-grape-soft" },
  { key: "stamps", emoji: "🎟️", title: "攤位集章", desc: "逛攤位收集印章", bg: "bg-mint-soft" },
  { key: "prizes", emoji: "🎁", title: "抽獎", desc: "看看有沒有中大獎", bg: "bg-yellow-soft" },
] as const;

export default async function HomePage({ params, searchParams }: PageProps<"/e/[code]/home">) {
  const { code } = await params;
  const sp = await searchParams;
  const event = await getEventByCode(code);
  if (!event) notFound();
  const me = await getMe(event.id);
  if (!me) redirect(`/e/${event.code}`);

  const state = await getState(event.id);

  const [boothList, mine] = event.boothsEnabled
    ? await Promise.all([listBooths(event.id), myStampBoothIds(me.id)])
    : [[], new Set<string>()];
  const stampGoal = effectiveGoal(event.stampGoal, boothList.length);
  const [wins, openPolls, quizOn] = await Promise.all([
    event.modules.draw ? myWinCount(me.id) : 0,
    event.modules.poll ? openPollCount(event.id) : 0,
    event.modules.quiz ? quizLive(event.id) : false,
  ]);
  const enabled: Record<(typeof TILES)[number]["key"], boolean> = {
    poll: event.modules.poll,
    quiz: event.modules.quiz,
    stamps: event.boothsEnabled,
    prizes: event.modules.draw,
  };
  const tiles = TILES.filter((t) => enabled[t.key]);

  const welcome = sp.welcome === "1" ? "new" : sp.welcome === "back" ? "back" : null;

  return (
    <main className="bg-dots relative min-h-dvh overflow-hidden">
      <Confetti />
      <div className="relative mx-auto flex max-w-md flex-col gap-5 px-4 pb-12 pt-6">
        <header className="flex items-center justify-between">
          <Brand />
          <span className="max-w-[55%] truncate text-sm font-bold text-ink-soft">{event.name}</span>
        </header>

        <section className="sticker relative overflow-hidden p-5 animate-rise">
          <div className="flex items-center gap-4">
            <Avatar emoji={me.avatar} bg={avatarBg(me.avatar)} size={72} className="animate-pop" />
            <div className="min-w-0">
              <p className="text-sm font-bold text-ink-soft">
                {welcome === "back" ? "歡迎回來！" : welcome === "new" ? "簽到成功！" : "嗨！"}
              </p>
              <h1 className="truncate text-2xl font-black">{me.displayName}</h1>
              <div className="mt-1 flex flex-wrap gap-2">
                <Badge tone="mint">✓ 已簽到</Badge>
                {me.seq && (
                  <Badge tone="yellow">
                    報到序號 <span className="font-display">{fmtSeq(me.seq)}</span>
                  </Badge>
                )}
                {event.modules.onsite && me.verifiedAt && <Badge tone="sky">📍 已現場報到</Badge>}
              </div>
            </div>
          </div>
          {welcome === "new" && (
            <p className="mt-4 rounded-2xl bg-yellow-soft px-4 py-3 text-[15px] font-bold">
              🎉 抬頭看看大螢幕，你的頭像已經上牆囉！
            </p>
          )}
        </section>

        {event.modules.onsite && !me.verifiedAt && event.status !== "ended" && (
          <Link
            href={`/e/${event.code}/onsite`}
            className="sticker focus-ring flex items-center gap-4 bg-sky-soft p-4 transition-transform hover:-translate-y-0.5 animate-rise"
          >
            <span className="text-4xl" aria-hidden>
              📍
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-lg font-black">到場了嗎？完成現場報到</span>
              <span className="text-sm font-semibold text-ink-soft">輸入大螢幕上的 4 位數報到碼</span>
            </span>
            <span className="text-2xl font-black" aria-hidden>
              →
            </span>
          </Link>
        )}

        <LiveBanner code={event.code} initialScene={state.scene} initialVersion={state.version} initialWins={wins} />

        <section aria-labelledby="games" className="space-y-3">
          <h2 id="games" className="px-1 text-lg font-black">
            活動<span className="highlight">任務</span>
          </h2>
          <div className="grid grid-cols-2 gap-3">
            {tiles.map((t, i) =>
              t.key === "prizes" ? (
                <Link
                  key={t.key}
                  href={`/e/${event.code}/prizes`}
                  className={`sticker focus-ring relative flex min-h-36 flex-col justify-between p-4 transition-transform animate-rise hover:-translate-y-0.5 ${t.bg}`}
                  style={{ animationDelay: `${0.05 * i}s` }}
                >
                  <span className="text-4xl" aria-hidden>
                    {t.emoji}
                  </span>
                  <div>
                    <h3 className="text-lg font-black">{t.title}</h3>
                    <p className="text-sm font-semibold text-ink-soft">{wins ? `你已中獎 ${wins} 項！` : t.desc}</p>
                  </div>
                  <span className="absolute right-3 top-3 rounded-full border-2 border-ink bg-yellow px-2 text-xs font-black">
                    {wins ? "中獎 🎉" : event.modules.desk ? "通行 QR" : "開放中"}
                  </span>
                </Link>
              ) : t.key === "poll" ? (
                <Link
                  key={t.key}
                  href={`/e/${event.code}/poll`}
                  className={`sticker focus-ring relative flex min-h-36 flex-col justify-between p-4 transition-transform animate-rise hover:-translate-y-0.5 ${t.bg}`}
                  style={{ animationDelay: `${0.05 * i}s` }}
                >
                  <span className="text-4xl" aria-hidden>
                    {t.emoji}
                  </span>
                  <div>
                    <h3 className="text-lg font-black">{t.title}</h3>
                    <p className="text-sm font-semibold text-ink-soft">{openPolls ? `${openPolls} 題投票進行中` : t.desc}</p>
                  </div>
                  <span
                    className={`absolute right-3 top-3 rounded-full border-2 border-ink px-2 text-xs font-black ${openPolls ? "bg-pink text-white" : "bg-white"}`}
                  >
                    {openPolls ? "投票中" : "看結果"}
                  </span>
                </Link>
              ) : t.key === "quiz" ? (
                <Link
                  key={t.key}
                  href={`/e/${event.code}/quiz`}
                  className={`sticker focus-ring relative flex min-h-36 flex-col justify-between p-4 transition-transform animate-rise hover:-translate-y-0.5 ${t.bg}`}
                  style={{ animationDelay: `${0.05 * i}s` }}
                >
                  <span className="text-4xl" aria-hidden>
                    {t.emoji}
                  </span>
                  <div>
                    <h3 className="text-lg font-black">{t.title}</h3>
                    <p className="text-sm font-semibold text-ink-soft">{quizOn ? "題目出來了，快搶答！" : t.desc}</p>
                  </div>
                  <span
                    className={`absolute right-3 top-3 rounded-full border-2 border-ink px-2 text-xs font-black ${quizOn ? "bg-pink text-white" : "bg-white"}`}
                  >
                    {quizOn ? "作答中" : "看排名"}
                  </span>
                </Link>
              ) : (
                <Link
                  key={t.key}
                  href={`/e/${event.code}/stamps`}
                  className={`sticker focus-ring relative flex min-h-36 flex-col justify-between p-4 transition-transform animate-rise hover:-translate-y-0.5 ${t.bg}`}
                  style={{ animationDelay: `${0.05 * i}s` }}
                >
                  <span className="text-4xl" aria-hidden>
                    {t.emoji}
                  </span>
                  <div>
                    <h3 className="text-lg font-black">{t.title}</h3>
                    <p className="text-sm font-semibold text-ink-soft">
                      已集 <span className="font-display text-base text-ink">{mine.size}</span> / {stampGoal} 章
                    </p>
                  </div>
                  <span className="absolute right-3 top-3 rounded-full border-2 border-ink bg-yellow px-2 text-xs font-black">
                    {mine.size >= stampGoal && boothList.length ? "已集滿 🏅" : "開放中"}
                  </span>
                </Link>
              ),
            )}
          </div>
        </section>

        <p className="text-center text-xs text-ink-soft">保持此頁面開啟，主持人開放活動時會自動通知你 ✨</p>
      </div>
    </main>
  );
}
