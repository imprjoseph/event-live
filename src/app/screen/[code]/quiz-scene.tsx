"use client";

import { useIsPro } from "@/components/tone";
import { E } from "@/components/icons";
import { useEffect, useState } from "react";
import type { LeaderboardData, QuizScreenData } from "@/server/quiz";
import { avatarBg } from "@/lib/avatars";
import { AvatarFace, cx } from "@/components/ui";

const COLORS = ["#ff5a7a", "#4d8dff", "#ffc93c", "#1fbf9a", "#8b5cf6", "#ff8f5a"];
const SHAPES = ["▲", "◆", "●", "■", "★", "♥"];
const MEDAL = ["🥇", "🥈", "🥉"];

/** 大螢幕問答：題目＋大倒數；時間到顯示「時間到」；公布後揭曉正解、分布與最快答對 */
export function QuizScene({ data, qr, joinUrl }: { data: QuizScreenData; qr: string; joinUrl: string }) {
  const pro = useIsPro();
  const left = useCountdown(data.closesAt, data.serverTime);
  const readyLeft = useCountdown(data.opensAt, data.serverTime);
  const base = data.status === "ready" && readyLeft === 0 ? "open" : data.status;
  const status = base === "open" && left === 0 ? "closed" : base;
  const reveal = data.reveal;
  const maxCount = reveal ? Math.max(1, ...data.options.map((o) => reveal.counts[o.id] ?? 0)) : 1;

  if (status === "ready") {
    return (
      <>
        <section className="absolute left-16 right-[540px] top-[140px] bottom-14 flex flex-col items-center justify-center text-center">
          <span className="rounded-full border-[4px] border-[#1c1530] bg-grape px-6 py-1.5 font-display text-[30px] font-bold shadow-[0_5px_0_#1c1530]">
            Q{data.number} / {data.of}・{data.points} 分
          </span>
          <p className="mt-8 text-[64px] font-black [text-shadow:0_6px_0_#1c1530]">準備好！題目即將出現</p>
          <p
            key={readyLeft}
            className="mt-6 grid h-[300px] w-[300px] animate-pop place-items-center rounded-full border-[8px] border-[#1c1530] bg-yellow font-display text-[180px] font-bold leading-none text-ink shadow-[0_12px_0_#1c1530]"
          >
            {readyLeft ?? "…"}
          </p>
          <p className="mt-8 text-[30px] font-bold text-white/70">打開手機的問答頁，倒數結束就開始計時</p>
        </section>
        <aside className="absolute right-16 top-[140px] bottom-14 flex w-[430px] flex-col items-center justify-center">
          <div className="rounded-[28px] border-[5px] border-[#1c1530] bg-white p-3 shadow-[0_8px_0_#1c1530]">
            <div style={{ width: 260, height: 260 }} className="[&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: qr }} />
          </div>
          <p className="mt-4 text-[30px] font-black">
            <E>📱 </E>掃碼作答
          </p>
          <p className="max-w-[430px] truncate font-display text-base text-white/60">{joinUrl.replace(/^https?:\/\//, "")}</p>
        </aside>
      </>
    );
  }

  return (
    <>
      <section className="absolute left-16 right-[540px] top-[140px] bottom-14 flex flex-col">
        <div className="flex items-center gap-4">
          <span className="rounded-full border-[4px] border-[#1c1530] bg-grape px-6 py-1.5 font-display text-[30px] font-bold shadow-[0_5px_0_#1c1530]">
            Q{data.number} / {data.of}
          </span>
          <span className="text-[26px] font-bold text-white/60">
            {data.kind === "multi" ? "複選・全對才得分" : data.kind === "truefalse" ? "是非題" : "單選"}・{data.points} 分
          </span>
        </div>
        <h1 className="mt-6 text-[64px] font-black leading-[1.18] [text-wrap:balance] [text-shadow:0_6px_0_#1c1530]">{data.prompt}</h1>

        <div className={cx("mt-auto grid gap-5", data.options.length > (pro ? 4 : 2) ? "grid-cols-2" : "grid-cols-1")}>
          {data.options.map((o, i) => {
            const right = reveal?.correct.includes(o.id);
            const n = reveal?.counts[o.id] ?? 0;
            return (
              <div
                key={o.id}
                className={cx(
                  "relative flex min-h-[124px] items-center gap-5 overflow-hidden rounded-[30px] border-[5px] border-[#1c1530] px-7 py-4 text-[40px] font-black shadow-[0_7px_0_#1c1530] transition-all duration-500",
                  reveal && !right && (pro ? "opacity-60" : "opacity-35 grayscale"),
                  reveal && right && !pro && "scale-[1.02]",
                )}
                style={
                  pro
                    ? { background: reveal && right ? "var(--color-mint)" : "rgb(255 255 255 / 0.12)", color: "#fff" }
                    : { background: COLORS[i % COLORS.length], color: i % COLORS.length === 2 ? "#2b2140" : "#fff" }
                }
              >
                {reveal && (
                  <span
                    className="absolute inset-y-0 left-0 bg-black/15 transition-[width] duration-700"
                    style={{ width: `${(n / maxCount) * 100}%` }}
                    aria-hidden
                  />
                )}
                <span className="relative text-[44px]">{reveal && right ? "✓" : pro ? String.fromCharCode(65 + i) : SHAPES[i % SHAPES.length]}</span>
                <span className="relative flex-1 leading-tight">{o.label}</span>
                {reveal && (
                  <span className="relative rounded-full border-[3px] border-[#1c1530] bg-white px-4 font-display text-[32px] leading-[50px] text-ink">
                    {n}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <aside className="absolute right-16 top-[140px] bottom-14 flex w-[430px] flex-col items-center gap-7">
        {status === "open" ? (
          <>
            <Timer left={left} total={data.timeLimitSec} />
            <Stat label="已作答" value={data.answered} tone="bg-yellow text-ink" />
            <div className="mt-auto flex flex-col items-center">
              <div className="rounded-[28px] border-[5px] border-[#1c1530] bg-white p-3 shadow-[0_8px_0_#1c1530]">
                <div style={{ width: 200, height: 200 }} className="[&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: qr }} />
              </div>
              <p className="mt-3 text-[26px] font-black">
                <E>📱 </E>掃碼作答
              </p>
              <p className="max-w-[430px] truncate font-display text-base text-white/60">{joinUrl.replace(/^https?:\/\//, "")}</p>
            </div>
          </>
        ) : status === "closed" ? (
          <>
            <div className="w-full animate-pop rounded-[36px] border-[5px] border-[#1c1530] bg-pink px-6 py-8 text-center shadow-[0_10px_0_#1c1530]">
              <p className="text-[90px] leading-none">
                <E i="clock">⏰</E>
              </p>
              <p className="mt-3 text-[54px] font-black">時間到！</p>
              <p className="mt-1 text-[26px] font-bold text-white/85">答案即將揭曉…</p>
            </div>
            <Stat label="作答人數" value={data.answered} tone="bg-yellow text-ink" />
          </>
        ) : status === "revealed" && reveal ? (
          <>
            <div className="w-full rounded-[36px] border-[5px] border-[#1c1530] bg-mint px-6 py-6 text-center shadow-[0_10px_0_#1c1530]">
              <p className="text-[28px] font-black">答對人數</p>
              <p className="font-display text-[110px] font-bold leading-none">{reveal.correctCount}</p>
              <p className="text-[24px] font-bold text-white/85">
                / {data.answered} 人作答
                {data.answered ? `・${Math.round((reveal.correctCount / data.answered) * 100)}%` : ""}
              </p>
            </div>
            {reveal.fastest.length > 0 && (
              <div className="w-full rounded-[32px] border-[5px] border-white/15 bg-white/[0.08] px-6 py-5">
                <p className="mb-3 text-[26px] font-black">
                  <E>⚡ </E>最快答對
                </p>
                <ol className="space-y-3">
                  {reveal.fastest.map((p, i) => (
                    <li key={p.id} className="flex animate-rise items-center gap-3" style={{ animationDelay: `${0.15 * i}s` }}>
                      <span className="w-10 text-[34px]">
                        <span className="emo">{MEDAL[i]}</span>
                        <span className="ico">{i + 1}</span>
                      </span>
                      <span
                        className="avatar grid h-14 w-14 shrink-0 place-items-center rounded-full border-[3px] border-[#1c1530] text-[30px]"
                        style={{ background: avatarBg(p.avatar) }}
                      >
                        <AvatarFace emoji={p.avatar} name={p.name} />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[28px] font-black">{p.name}</span>
                      <span className="font-display text-[24px] text-white/70">{(p.elapsedMs / 1000).toFixed(1)}s</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </>
        ) : (
          <Stat label="準備出題" value={0} tone="bg-white text-ink" />
        )}
      </aside>
    </>
  );
}

function Timer({ left, total }: { left: number | null; total: number }) {
  const k = left !== null ? Math.max(0, Math.min(1, left / total)) : 1;
  const r = 120;
  const c = 2 * Math.PI * r;
  const urgent = left !== null && left <= 5;
  return (
    <div className={cx("relative grid h-[300px] w-[300px] place-items-center", urgent && "animate-pulse")}>
      <svg viewBox="0 0 300 300" className="absolute inset-0 -rotate-90">
        <circle cx="150" cy="150" r={r} fill="#ffffff" stroke="#1c1530" strokeWidth="14" />
        <circle
          cx="150"
          cy="150"
          r={r}
          fill="none"
          stroke={urgent ? "var(--color-urgent, #ff5a7a)" : "var(--color-timer, #1fbf9a)"}
          strokeWidth="22"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - k)}
          style={{ transition: "stroke-dashoffset .25s linear" }}
        />
      </svg>
      <span className={cx("relative font-display text-[120px] font-bold leading-none", urgent ? "text-(--color-urgent,#ff5a7a)" : "text-ink")}>
        {left ?? "—"}
      </span>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className={cx("w-full rounded-[36px] border-[5px] border-[#1c1530] px-6 py-5 text-center shadow-[0_10px_0_#1c1530]", tone)}>
      <p className="text-[28px] font-black">{label}</p>
      <p className="font-display text-[100px] font-bold leading-none tracking-tight">{value.toLocaleString("zh-TW")}</p>
    </div>
  );
}

/** 大螢幕排行榜：前三名頒獎台＋第 4–10 名 */
export function LeaderboardScene({ data }: { data: LeaderboardData }) {
  const pro = useIsPro();
  const podium = [data.top[1], data.top[0], data.top[2]];
  const rest = data.top.slice(3);
  const heights = [300, 400, 230];
  const tones = ["#4d8dff", "#ffc93c", "#ff8f5a"];
  return (
    <>
      <h1 className="absolute left-16 top-[130px] text-[60px] font-black [text-shadow:0_6px_0_#1c1530]">
        <E>🏆 </E>問答排行榜{" "}
        <span className="ml-3 text-[28px] font-bold text-white/60">
          已公布 {data.revealed} 題・{data.players} 人上榜
        </span>
      </h1>
      {data.top.length === 0 ? (
        <section className="absolute inset-0 grid place-items-center">
          <div className="text-center">
            <p className="emo animate-wiggle text-[140px]">🧠</p>
            <p className="mt-4 text-5xl font-black">公布第一題答案後就會出現排名！</p>
          </div>
        </section>
      ) : (
        <>
          <section className="absolute bottom-14 left-16 flex w-[1000px] items-end justify-center gap-6">
            {podium.map((p, i) =>
              p ? (
                <div key={p.id} className="flex w-[300px] animate-rise flex-col items-center" style={{ animationDelay: `${[0.4, 0.8, 0][i]}s` }}>
                  <span
                    className="avatar grid h-[130px] w-[130px] place-items-center rounded-full border-[5px] border-[#1c1530] text-[72px] shadow-[0_8px_0_#1c1530]"
                    style={{ background: avatarBg(p.avatar) }}
                  >
                    <AvatarFace emoji={p.avatar} name={p.name} />
                  </span>
                  <p className="mt-3 max-w-[300px] truncate text-[38px] font-black">{p.name}</p>
                  <p className="font-display text-[34px] text-yellow">{p.score.toLocaleString("zh-TW")}</p>
                  <div
                    className="mt-3 flex w-full items-start justify-center rounded-t-[30px] border-[5px] border-b-0 border-[#1c1530] pt-4 text-[90px]"
                    style={{ height: heights[i], background: pro ? (i === 1 ? "var(--color-yellow)" : "rgb(255 255 255 / 0.16)") : tones[i] }}
                  >
                    {MEDAL[p.rank - 1] && !pro ? (
                      MEDAL[p.rank - 1]
                    ) : (
                      <span className={cx("font-display text-[70px] font-bold", pro && i !== 1 ? "text-white" : "text-ink")}>{p.rank}</span>
                    )}
                  </div>
                </div>
              ) : (
                <div key={i} className="w-[300px]" />
              ),
            )}
          </section>
          {!(pro && rest.length === 0) && (
            <section className="absolute right-16 top-[240px] bottom-14 w-[680px] rounded-[40px] border-[5px] border-white/15 bg-white/[0.06] p-8">
              {rest.length === 0 ? (
                <p className="mt-40 text-center text-[34px] font-black text-white/60">
                  <E>還有更多人等著擠進前十名！</E>
                  <span className="ico">目前僅有以上名次</span>
                </p>
              ) : (
                <ol className="space-y-4">
                  {rest.map((p, i) => (
                    <li key={p.id} className="flex animate-rise items-center gap-4" style={{ animationDelay: `${1.2 + 0.08 * i}s` }}>
                      <span className="w-14 text-center font-display text-[38px] text-white/70">{p.rank}</span>
                      <span
                        className="avatar grid h-16 w-16 shrink-0 place-items-center rounded-full border-[4px] border-[#1c1530] text-[34px]"
                        style={{ background: avatarBg(p.avatar) }}
                      >
                        <AvatarFace emoji={p.avatar} name={p.name} />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[34px] font-black">{p.name}</span>
                      <span className="text-[22px] font-bold text-white/60">答對 {p.correct}</span>
                      <span className="w-[150px] text-right font-display text-[34px] text-yellow">{p.score.toLocaleString("zh-TW")}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          )}
        </>
      )}
    </>
  );
}

function useCountdown(closesAt: number | null, serverTime: number) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!closesAt) return;
    // 以伺服器時間計算，避免大螢幕電腦時鐘不準
    const skew = serverTime - Date.now();
    const tick = () => setLeft(Math.max(0, Math.ceil((closesAt - (Date.now() + skew)) / 1000)));
    tick();
    const id = setInterval(tick, 200);
    return () => clearInterval(id);
  }, [closesAt, serverTime]);
  return closesAt ? left : null;
}
