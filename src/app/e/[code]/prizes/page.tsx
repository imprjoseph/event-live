import { E } from "@/components/icons";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Avatar, Badge, Brand, Confetti, cx } from "@/components/ui";
import { AutoRefresh } from "@/components/auto-refresh";
import { avatarBg } from "@/lib/avatars";
import { getMe } from "@/lib/participant";
import { fmtSeq } from "@/lib/seq";
import { qrSvg } from "@/lib/qr";
import { effectiveGoal, listBooths, myStampBoothIds } from "@/server/booths";
import { POOL_LABEL, listPrizes, myResults, passCode } from "@/server/draw";
import { getEventByCode } from "@/server/events";

export const metadata: Metadata = { title: "抽獎與通行 QR" };

export default async function PrizesPage({ params }: PageProps<"/e/[code]/prizes">) {
  const { code } = await params;
  const event = await getEventByCode(code);
  if (!event || (!event.modules.draw && !event.modules.desk)) notFound();
  const me = await getMe(event.id);
  if (!me) redirect(`/e/${event.code}`);

  const [results, prizeList, boothList, mine] = await Promise.all([
    event.modules.draw ? myResults(me.id) : Promise.resolve([]),
    event.modules.draw ? listPrizes(event.id) : Promise.resolve([]),
    event.boothsEnabled ? listBooths(event.id) : Promise.resolve([]),
    event.boothsEnabled ? myStampBoothIds(me.id) : Promise.resolve(new Set<string>()),
  ]);
  const qr = event.modules.desk ? await qrSvg(passCode(me.id)) : null;
  const wins = results.filter((r) => r.status === "won");
  const goal = effectiveGoal(event.stampGoal, boothList.length);
  const needVerify = prizeList.some((p) => p.pool === "verified");
  const needStamps = prizeList.some((p) => p.pool === "stamps");

  return (
    <main className="bg-dots relative min-h-dvh overflow-hidden">
      <AutoRefresh seconds={8} />
      <Confetti dense={wins.length > 0} />
      <div className="relative mx-auto flex max-w-md flex-col gap-5 px-4 pb-12 pt-6">
        <header className="flex items-center justify-between">
          <Link href={`/e/${event.code}/home`} className="focus-ring rounded-xl">
            <Brand />
          </Link>
          <Link href={`/e/${event.code}/home`} className="btn bg-white !min-h-10 !px-4 !text-sm">
            <E i="home">🏠</E> 首頁
          </Link>
        </header>

        {event.modules.draw && (
          <section className={cx("sticker relative overflow-hidden p-5 animate-rise", wins.length ? "bg-yellow" : "bg-white")}>
            <h1 className="text-[26px] font-black">{wins.length ? <><E>🎉 </E>恭喜你中獎了！</> : <><E>🎁 </E>我的抽獎</>}</h1>
            {results.length === 0 ? (
              <p className="mt-2 font-semibold text-ink-soft">目前還沒有中獎紀錄。抽獎時請留意大螢幕，中獎會立刻通知你！</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {results.map((r) => (
                  <li key={r.id} className="flex items-center gap-3 rounded-2xl border-[2.5px] border-ink bg-white px-3 py-2">
                    <span className="text-3xl">{r.prizeEmoji}</span>
                    <span className="min-w-0 flex-1 truncate text-lg font-black">{r.prizeName}</span>
                    {r.status === "backup" ? (
                      <Badge tone="white">備取</Badge>
                    ) : r.claimedAt ? (
                      <Badge tone="mint">✓ 已領取</Badge>
                    ) : (
                      <Badge tone="pink">待領取</Badge>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {wins.some((w) => !w.claimedAt) && (
              <p className="mt-3 rounded-2xl bg-white/80 px-3 py-2 text-sm font-bold">
                {event.modules.desk ? "請到領獎處出示下方的「通行 QR」，工作人員掃描後即可領獎。" : "請依主持人指示到領獎處領取獎品。"}
              </p>
            )}
          </section>
        )}

        {qr && (
          <section className="sticker flex flex-col items-center p-5 text-center animate-rise">
            <div className="flex items-center gap-3 self-stretch">
              <Avatar name={me.displayName} emoji={me.avatar} bg={avatarBg(me.avatar)} size={48} />
              <div className="min-w-0 text-left">
                <p className="text-sm font-bold text-ink-soft">我的通行 QR</p>
                <p className="truncate text-xl font-black">{me.displayName}</p>
                {me.seq && <p className="font-display text-sm font-bold text-ink-soft">{fmtSeq(me.seq)}</p>}
              </div>
              <span className="ml-auto">{me.verifiedAt ? <Badge tone="mint">✓ 已報到</Badge> : <Badge tone="white">未現場報到</Badge>}</span>
            </div>
            <div
              className="mt-4 w-64 rounded-3xl border-[2.5px] border-ink bg-white p-3 [&>svg]:h-auto [&>svg]:w-full"
              dangerouslySetInnerHTML={{ __html: qr }}
            />
            <p className="mt-3 text-sm font-semibold text-ink-soft">報到、領獎時出示給工作人員掃描。此 QR 不含個人資料，請勿分享給他人。</p>
          </section>
        )}

        {event.modules.draw && (needVerify || needStamps) && (
          <section className="sticker space-y-2 p-5">
            <h2 className="text-lg font-black">抽獎資格</h2>
            {needVerify && (
              <p className="flex items-center justify-between gap-3 font-bold">
                <span><E>📋 </E>{POOL_LABEL.verified}獎項</span>
                {me.verifiedAt ? (
                  <Badge tone="mint">✓ 符合</Badge>
                ) : event.modules.onsite ? (
                  <Link href={`/e/${event.code}/onsite`}>
                    <Badge tone="pink">前往現場報到 →</Badge>
                  </Link>
                ) : (
                  <Badge tone="pink">請到報到處掃碼</Badge>
                )}
              </p>
            )}
            {needStamps && (
              <p className="flex items-center justify-between gap-3 font-bold">
                <span>
                  <E>🎟️ </E>{POOL_LABEL.stamps}獎項（{mine.size}/{goal} 章）
                </span>
                {mine.size >= goal ? <Badge tone="mint">✓ 符合</Badge> : <Badge tone="pink">再 {goal - mine.size} 章</Badge>}
              </p>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
