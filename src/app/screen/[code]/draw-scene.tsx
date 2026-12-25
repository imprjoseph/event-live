"use client";

import { useIsPro } from "@/components/tone";
import { E } from "@/components/icons";
import { useEffect, useState } from "react";
import { fmtSeq } from "@/lib/seq";
import { avatarBg } from "@/lib/avatars";
import { AvatarFace, cx } from "@/components/ui";
import type { ScreenPerson, ScreenSnapshot } from "@/server/screen";

type DrawData = NonNullable<ScreenSnapshot["draw"]>;
export type DrawPlay = { drawId: string } | null;

/** 動畫長度：揭曉前的懸念時間 */
export const ANIM_MS = 5200;
const COLORS = ["#ff5a7a", "#ffc93c", "#1fbf9a", "#4d8dff", "#8b5cf6", "#ff8f5a"];

export default function DrawScene({ data, play }: { data: DrawData; play: DrawPlay }) {
  const pro = useIsPro();
  const [doneId, setDoneId] = useState<string | null>(null);
  const latestId = data.latest?.drawId ?? null;
  const active = !!play && play.drawId === latestId;

  useEffect(() => {
    if (!active || !play) return;
    const t = setTimeout(() => setDoneId(play.drawId), ANIM_MS);
    return () => clearTimeout(t);
  }, [active, play]);

  if (active && doneId !== play!.drawId && pro) return <NameRoll name={data.prize.name} sample={data.sample} winner={data.latest?.winners[0]} />;
  if (active && doneId !== play!.drawId) {
    const winner = data.latest?.winners[0];
    return (
      <section className="absolute inset-x-16 bottom-14 top-[140px] flex flex-col items-center">
        <h2 className="text-[56px] font-black [text-shadow:0_6px_0_#1c1530]">
          {data.prize.emoji} {data.prize.name} <span className="text-yellow">抽獎中…</span>
        </h2>
        <div className="relative mt-6 flex flex-1 items-center justify-center">
          {data.prize.animation === "balls" ? (
            <BallsAnim winner={winner} />
          ) : data.prize.animation === "slot" ? (
            <SlotAnim sample={data.sample} winner={winner} />
          ) : (
            <BoxAnim sample={data.sample} />
          )}
        </div>
      </section>
    );
  }

  if (!data.latest) return <Intro data={data} />;
  return <Results data={data} fresh={active} />;
}

/** 研討會抽獎動畫：姓名滾動後停在得主 */
function NameRoll({ name, sample, winner }: { name: string; sample: ScreenPerson[]; winner?: ScreenPerson }) {
  const ROW = 200;
  const pool = sample.length ? sample : winner ? [winner] : [];
  const reel = pool.length ? [...Array.from({ length: 34 }, (_, i) => pool[i % pool.length]), winner ?? pool[0]] : [];
  return (
    <section className="absolute inset-x-16 bottom-16 top-[150px] flex flex-col items-center justify-center">
      <h2 className="text-[56px] font-bold">{name}</h2>
      <p className="mt-2 text-[30px] font-medium text-white/75">抽獎進行中</p>
      <div className="mt-12 h-[200px] w-[1200px] overflow-hidden rounded-[14px] bg-white text-ink">
        <div style={{ "--reel-end": `${-(reel.length - 1) * ROW}px`, animation: `reel-spin ${ANIM_MS - 700}ms cubic-bezier(.12,.75,.2,1) both` } as React.CSSProperties}>
          {reel.map((p, i) => (
            <div key={i} className="flex items-center justify-center px-10" style={{ height: ROW }}>
              <span className="truncate text-[100px] font-bold">{p.name}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------ 預告 ------------------------------ */

function Intro({ data }: { data: DrawData }) {
  return (
    <section className="absolute inset-x-16 bottom-16 top-[150px] flex items-center justify-center gap-24">
      <div className="deco relative grid h-[520px] w-[520px] place-items-center">
        <div className="absolute inset-0 rounded-full border-[6px] border-dashed border-yellow/50" style={{ animation: "spin-slow 24s linear infinite" }} />
        <div className="grid h-[400px] w-[400px] place-items-center rounded-full border-[6px] border-[#1c1530] bg-yellow shadow-[0_14px_0_#1c1530]" style={{ animation: "glow-pulse 2.4s ease-in-out infinite" }}>
          <span className="animate-float text-[220px] leading-none">{data.prize.emoji}</span>
        </div>
      </div>
      <div className="max-w-[820px]">
        <p className="inline-block rotate-[-2deg] in-data-stage:rotate-0 rounded-full border-[4px] border-[#1c1530] bg-pink px-6 py-2 text-[30px] font-black">
          下一個獎項<E> 🎉</E>
        </p>
        <h1 className="mt-6 text-[110px] font-black leading-[1.05] [text-wrap:balance] [text-shadow:0_8px_0_#1c1530]">{data.prize.name}</h1>
        <div className="mt-8 flex flex-wrap gap-4 text-[32px] font-black">
          <span className="rounded-full bg-white/10 px-6 py-2">名額 {data.prize.quantity} 名</span>
          <span className="rounded-full bg-white/10 px-6 py-2">
            {data.prize.poolLabel} {data.poolSize} 人
          </span>
        </div>
        <p className="mt-10 animate-pulse text-[40px] font-black text-yellow"><E>準備開抽，祝大家好運！</E>
          <span className="ico">即將抽出得獎者</span></p>
      </div>
    </section>
  );
}

/* ------------------------------ 揭曉 ------------------------------ */

function Results({ data, fresh }: { data: DrawData; fresh: boolean }) {
  // 剛抽完顯示這一輪得主；之後（或重新整理）顯示此獎項全部得主
  const list = fresh ? data.latest!.winners : data.allWinners;
  const shown = list.slice(0, 40);
  const more = list.length - shown.length;
  const size = shown.length === 1 ? "xl" : shown.length <= 8 ? "lg" : "sm";
  const remaining = Math.max(0, data.prize.quantity - data.won);

  return (
    <section className="absolute inset-x-16 bottom-12 top-[130px] flex flex-col">
      {fresh && <ConfettiRain />}
      <div className="flex items-end justify-between">
        <h2 className="text-[60px] font-black leading-tight [text-shadow:0_6px_0_#1c1530]">
          <E>{data.prize.emoji} </E>
          {data.prize.name}
          <span className="ml-5 text-[40px] text-yellow">{fresh ? "恭喜得主！" : "得獎名單"}</span>
        </h2>
        <p className="pb-2 text-[26px] font-bold text-white/70">
          已抽 {data.won} / {data.prize.quantity}
          {remaining > 0 && `・還有 ${remaining} 名`}
        </p>
      </div>
      <div className="mt-8 flex flex-1 items-center justify-center">
        {shown.length === 0 ? (
          <p className="text-5xl font-black text-white/70">本獎項得主已更新，請稍候<E> ✨</E></p>
        ) : size === "xl" ? (
          <WinnerCard p={shown[0]} i={0} size="xl" />
        ) : (
          <ul className={cx("grid w-full justify-center", size === "lg" ? "grid-cols-4 gap-8" : "grid-cols-8 gap-5")}>
            {shown.map((p, i) => (
              <li key={p.id}>
                <WinnerCard p={p} i={i} size={size} />
              </li>
            ))}
          </ul>
        )}
      </div>
      {more > 0 && <p className="mt-4 text-center text-3xl font-black text-white/80">還有 {more} 位得主，請看手機通知<E> 📱</E></p>}
      {fresh && <p className="mt-4 text-center text-[28px] font-bold text-white/70">得主請留意手機通知，並至領獎處出示「我的通行 QR」</p>}
    </section>
  );
}

function WinnerCard({ p, i, size }: { p: ScreenPerson; i: number; size: "xl" | "lg" | "sm" }) {
  const dims = { xl: { av: 300, font: 120, pad: "px-24 py-14" }, lg: { av: 150, font: 46, pad: "px-6 py-7" }, sm: { av: 92, font: 26, pad: "px-3 py-4" } }[size];
  return (
    <div
      className={cx(
        "flex flex-col items-center rounded-[36px] border-[5px] border-[#1c1530] bg-white text-center text-ink shadow-[0_10px_0_#1c1530] animate-pop",
        dims.pad,
      )}
      style={{ animationDelay: `${Math.min(i, 20) * 0.12}s`, ...(size === "xl" ? { animation: "var(--winner-anim, pop .6s cubic-bezier(.34,1.56,.64,1) both, glow-pulse 2s 0.6s ease-in-out infinite)" } : {}) }}
    >
      <span
        className="avatar grid place-items-center rounded-full border-[5px] border-[#1c1530]"
        style={{ width: dims.av, height: dims.av, background: avatarBg(p.avatar), fontSize: dims.av * 0.55, lineHeight: 1 }}
      >
        <AvatarFace emoji={p.avatar} name={p.name} />
      </span>
      <span className="mt-4 max-w-full truncate font-black" style={{ fontSize: dims.font }}>
        {p.name}
      </span>
      {p.seq ? (
        <span className="mt-1 rounded-full border-[3px] border-[#1c1530] bg-yellow px-4 font-display font-bold" style={{ fontSize: Math.max(18, dims.font * 0.36) }}>
          {fmtSeq(p.seq)}
        </span>
      ) : null}
    </div>
  );
}

function ConfettiRain() {
  return (
    <div aria-hidden className="deco pointer-events-none absolute -top-[130px] left-[-64px] right-[-64px] h-[1080px] overflow-hidden">
      {Array.from({ length: 60 }, (_, i) => (
        <span
          key={i}
          className="absolute top-0 block rounded-sm"
          style={{
            left: `${(i * 37) % 100}%`,
            width: 14 + (i % 3) * 6,
            height: 22 + (i % 4) * 6,
            background: COLORS[i % COLORS.length],
            animation: `confetti-fall ${3.2 + (i % 5) * 0.5}s linear ${(i % 12) * 0.25}s infinite`,
          }}
        />
      ))}
    </div>
  );
}

/* ------------------------------ 動畫：摸彩箱 ------------------------------ */

function BoxAnim({ sample }: { sample: ScreenPerson[] }) {
  const names = sample.length ? sample : [{ id: "x", name: "???", avatar: "🎟️" }];
  return (
    <div className="relative grid h-[760px] w-[1200px] place-items-center">
      {Array.from({ length: 22 }, (_, i) => {
        const angle = (i / 22) * Math.PI - Math.PI; // 上半圓
        const dist = 380 + (i % 4) * 60;
        const p = names[i % names.length];
        return (
          <span
            key={i}
            className="absolute left-1/2 top-[330px] -ml-[90px] flex h-[64px] w-[180px] items-center gap-2 rounded-xl border-[4px] border-[#1c1530] bg-yellow px-3 text-[24px] font-black text-ink"
            style={
              {
                "--dx": `${Math.cos(angle) * dist}px`,
                "--dy": `${Math.sin(angle) * dist * 0.75 - 40}px`,
                "--rot": `${((i * 47) % 70) - 35}deg`,
                animation: `ticket-fly 1.5s cubic-bezier(.2,.7,.3,1) ${(i % 11) * 0.13}s infinite`,
              } as React.CSSProperties
            }
          >
            <span>{p.avatar}</span>
            <span className="truncate">{p.name}</span>
          </span>
        );
      })}
      <div className="absolute top-[300px]" style={{ animation: "box-shake .38s ease-in-out infinite" }}>
        <div className="relative h-[400px] w-[560px] rounded-[40px] border-[6px] border-[#1c1530] bg-pink shadow-[0_16px_0_#1c1530]">
          <div className="absolute -top-[6px] left-1/2 h-[34px] w-[240px] -translate-x-1/2 rounded-b-3xl border-[6px] border-t-0 border-[#1c1530] bg-[#1c1530]" />
          <div className="absolute inset-x-10 top-16 grid h-[200px] place-items-center rounded-[28px] border-[5px] border-[#1c1530] bg-white">
            <p className="text-[76px] font-black leading-none text-pink">LUCKY</p>
            <p className="-mt-6 text-[44px] font-black tracking-[0.3em] text-ink">★ BOX ★</p>
          </div>
          <div className="absolute bottom-6 left-1/2 flex -translate-x-1/2 gap-4">
            {[0, 1, 2, 3, 4].map((d) => (
              <span key={d} className="h-6 w-6 animate-pulse rounded-full border-[3px] border-[#1c1530] bg-yellow" style={{ animationDelay: `${d * 0.15}s` }} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------ 動畫：彩球機 ------------------------------ */

function BallsAnim({ winner }: { winner?: ScreenPerson }) {
  const R = 230;
  return (
    <div className="relative h-[780px] w-[900px]">
      {/* 機台底座 */}
      <div className="absolute bottom-0 left-1/2 h-[220px] w-[520px] -translate-x-1/2 rounded-t-[60px] rounded-b-[30px] border-[6px] border-[#1c1530] bg-sky shadow-[0_14px_0_#1c1530]">
        <div className="absolute left-1/2 top-8 h-[110px] w-[150px] -translate-x-1/2 rounded-b-[60px] border-[6px] border-t-0 border-[#1c1530] bg-[#1c1530]/70" />
        <p className="absolute inset-x-0 bottom-5 text-center text-[34px] font-black">LUCKY BALLS</p>
      </div>
      {/* 玻璃球 */}
      <div className="absolute left-1/2 top-0 h-[560px] w-[560px] -translate-x-1/2 overflow-hidden rounded-full border-[6px] border-[#1c1530] bg-white/15 shadow-[inset_0_-30px_60px_rgb(255_255_255_/_0.15)]">
        {Array.from({ length: 28 }, (_, i) => {
          const pt = (k: number) => {
            const a = ((i * 73 + k * 131) % 360) * (Math.PI / 180);
            const r = ((i * 29 + k * 53) % 100) / 100 * (R - 40);
            return [`${Math.cos(a) * r}px`, `${Math.sin(a) * r}px`];
          };
          const [x1, y1] = pt(1), [x2, y2] = pt(2), [x3, y3] = pt(3), [x4, y4] = pt(4);
          return (
            <span
              key={i}
              className="absolute left-1/2 top-1/2 -ml-[34px] -mt-[34px] grid h-[68px] w-[68px] place-items-center rounded-full border-[4px] border-[#1c1530] text-[26px] font-black text-white"
              style={
                {
                  background: `radial-gradient(circle at 30% 30%, #fff8, transparent 40%), ${COLORS[i % COLORS.length]}`,
                  "--x1": x1, "--y1": y1, "--x2": x2, "--y2": y2, "--x3": x3, "--y3": y3, "--x4": x4, "--y4": y4,
                  animation: `ball-bounce ${0.7 + (i % 5) * 0.15}s linear ${(i % 7) * -0.2}s infinite`,
                } as React.CSSProperties
              }
            >
              {(i % 9) + 1}
            </span>
          );
        })}
        <span className="absolute left-[18%] top-[12%] h-[90px] w-[40px] rotate-[30deg] rounded-full bg-white/40" />
      </div>
      {/* 掉出的得主球 */}
      <div
        className="absolute left-1/2 top-[520px] -ml-[80px] grid h-[160px] w-[160px] place-items-center rounded-full border-[6px] border-[#1c1530] text-[80px]"
        style={{
          background: `radial-gradient(circle at 30% 30%, #fffa, transparent 40%), #ffc93c`,
          animation: "ball-out 1.2s cubic-bezier(.3,1.4,.6,1) 3.4s both",
        }}
      >
        {winner?.avatar ?? "⭐"}
      </div>
    </div>
  );
}

/* ------------------------------ 動畫：拉霸機 ------------------------------ */

function SlotAnim({ sample, winner }: { sample: ScreenPerson[]; winner?: ScreenPerson }) {
  const names = sample.length ? sample : [{ id: "x", name: "???", avatar: "🎰" }];
  const ROW = 190;
  const reel = [...Array.from({ length: 34 }, (_, i) => names[i % names.length]), winner ?? names[0]];
  return (
    <div className="relative flex items-center">
      <div className="relative rounded-[56px] border-[6px] border-[#1c1530] bg-pink px-14 pb-14 pt-10 shadow-[0_16px_0_#1c1530]">
        <div className="mb-6 flex justify-center gap-5">
          {Array.from({ length: 9 }, (_, i) => (
            <span key={i} className="h-7 w-7 animate-pulse rounded-full border-[3px] border-[#1c1530] bg-yellow" style={{ animationDelay: `${(i % 3) * 0.2}s` }} />
          ))}
        </div>
        <p className="mb-6 text-center text-[52px] font-black tracking-widest [text-shadow:0_5px_0_#1c1530]">JACKPOT</p>
        <div className="relative h-[190px] w-[1000px] overflow-hidden rounded-[30px] border-[6px] border-[#1c1530] bg-white">
          <div
            style={
              {
                "--reel-end": `${-(reel.length - 1) * ROW}px`,
                animation: `reel-spin ${ANIM_MS - 700}ms cubic-bezier(.12,.75,.2,1) both`,
              } as React.CSSProperties
            }
          >
            {reel.map((p, i) => (
              <div key={i} className="flex items-center justify-center gap-6 text-ink" style={{ height: ROW }}>
                <span
                  className="grid h-[120px] w-[120px] place-items-center rounded-full border-[5px] border-[#1c1530] text-[66px]"
                  style={{ background: avatarBg(p.avatar) }}
                >
                  {p.avatar}
                </span>
                <span className="max-w-[700px] truncate text-[88px] font-black">{p.name}</span>
              </div>
            ))}
          </div>
          <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(#0003,transparent_30%,transparent_70%,#0003)]" />
        </div>
      </div>
      {/* 拉桿 */}
      <div className="relative -ml-2 h-[360px] w-[60px]">
        <div className="absolute left-0 top-[180px] h-[60px] w-[50px] rounded-r-2xl border-[6px] border-l-0 border-[#1c1530] bg-sky" />
        <div className="absolute left-[34px] top-0 h-[200px] w-[18px] origin-bottom rounded-full border-[4px] border-[#1c1530] bg-white" style={{ animation: "box-shake 0.6s ease-in-out 2" }} />
        <div className="absolute -top-8 left-[20px] h-[52px] w-[52px] rounded-full border-[5px] border-[#1c1530] bg-yellow" />
      </div>
    </div>
  );
}
