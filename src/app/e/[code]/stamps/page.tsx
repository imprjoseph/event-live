import { E } from "@/components/icons";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Badge, Brand, Confetti, cx } from "@/components/ui";
import { StampSeal, seedOf } from "@/components/stamp";
import { getMe } from "@/lib/participant";
import { qrSvg } from "@/lib/qr";
import { effectiveGoal, listBooths, myStampBoothIds } from "@/server/booths";
import { passCode } from "@/server/draw";
import { getEventByCode } from "@/server/events";
import PassQr from "./pass-qr";

export const metadata: Metadata = { title: "我的集章卡" };

export default async function StampCardPage({ params }: PageProps<"/e/[code]/stamps">) {
  const { code } = await params;
  const event = await getEventByCode(code);
  if (!event || !event.boothsEnabled) notFound();
  const me = await getMe(event.id);
  if (!me) redirect(`/e/${event.code}`);

  const [all, mine] = await Promise.all([listBooths(event.id), myStampBoothIds(me.id)]);
  const goal = effectiveGoal(event.stampGoal, all.length);
  const count = all.filter((b) => mine.has(b.id)).length;
  const done = count >= goal && all.length > 0;
  const progress = Math.min(100, Math.round((count / Math.max(1, goal)) * 100));
  const staffBooth = all.some((b) => b.verifyMode === "staff" && !mine.has(b.id));
  const qr = await qrSvg(passCode(me.id));

  return (
    <main className="bg-dots relative min-h-dvh overflow-hidden">
      <Confetti dense={done} />
      <div className="relative mx-auto flex max-w-md flex-col gap-5 px-4 pb-12 pt-6">
        <header className="flex items-center justify-between">
          <Link href={`/e/${event.code}/home`} className="focus-ring rounded-xl">
            <Brand />
          </Link>
          <Link href={`/e/${event.code}/home`} className="btn bg-white !min-h-10 !px-4 !text-sm">
            <E i="home">🏠</E> 首頁
          </Link>
        </header>

        <section className={cx("sticker relative overflow-hidden p-5 animate-rise", done ? "bg-yellow-soft" : "bg-mint-soft")}>
          <p className="text-sm font-bold text-ink-soft">{me.displayName} 的</p>
          <h1 className="text-[28px] font-black">
            集章<span className="highlight">卡</span><E> 🎟️</E>
          </h1>
          <div className="mt-3 flex items-end justify-between gap-3">
            <p className="font-bold">
              <span className="font-display text-5xl">{count}</span>
              <span className="text-xl text-ink-soft"> / {goal}</span>
            </p>
            {done ? <Badge tone="pink"><E>🏅 </E>已集滿・可抽獎</Badge> : <Badge tone="white">再 {goal - count} 章就集滿</Badge>}
          </div>
          <div className="mt-3 h-5 overflow-hidden rounded-full border-2 border-ink bg-white">
            <div className="h-full rounded-full bg-mint" style={{ width: `${progress}%` }} />
          </div>
          {all.length > goal && (
            <p className="mt-2 text-sm font-semibold text-ink-soft">
              全部共 {all.length} 攤，集滿 {goal} 章即可取得抽獎資格，多逛多收藏！
            </p>
          )}
        </section>

        {all.length === 0 ? (
          <div className="sticker p-6 text-center font-bold text-ink-soft">攤位準備中，請稍後再回來看看<E> ✨</E></div>
        ) : (
          <section aria-label="攤位印章" className="grid grid-cols-3 gap-3">
            {all.map((b, i) => {
              const got = mine.has(b.id);
              return (
                <div
                  key={b.id}
                  className={cx(
                    "flex flex-col items-center gap-2 rounded-3xl border-[2.5px] p-3 text-center animate-rise",
                    got ? "border-ink bg-white shadow-[0_4px_0_#2b2140]" : "border-dashed border-ink/35 bg-white/60",
                  )}
                  style={{ animationDelay: `${0.03 * i}s` }}
                >
                  {got ? (
                    <StampSeal emoji={b.emoji} size={72} seed={seedOf(b.id)} />
                  ) : (
                    <span className="grid h-[72px] w-[72px] place-items-center rounded-full border-[3px] border-dashed border-ink/25 text-3xl grayscale opacity-40">
                      <E i="pin">{b.emoji}</E>
                    </span>
                  )}
                  <span className={cx("line-clamp-2 text-sm font-bold leading-tight", !got && "text-ink-soft")}>{b.name}</span>
                  {!got && b.verifyMode === "staff" && <span className="whitespace-nowrap text-[11px] font-bold text-grape"><E>🙋 </E>請人員蓋章</span>}
                  <span className="sr-only">{got ? "已集章" : "未集章"}</span>
                </div>
              );
            })}
          </section>
        )}

        <p className="rounded-2xl bg-white/80 px-4 py-3 text-center text-sm font-bold text-ink-soft">
          <E>📷 </E>到攤位用手機相機掃描攤位上的 QR Code 就能集章
          {staffBooth && <><br /><E>🙋 </E>標示「請人員蓋章」的攤位，請出示下方的集章 QR</>}
        </p>

        {all.length > 0 && <PassQr svg={qr} defaultOpen={staffBooth} count={count} />}
      </div>
    </main>
  );
}
