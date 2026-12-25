"use client";

import { useIsPro } from "@/components/tone";
import { E, Icon } from "@/components/icons";
import { useEffect, useRef, useState } from "react";
import type { PollScreenData } from "@/server/polls";
import { cx } from "@/components/ui";

const COLORS = ["#ff5a7a", "#ffc93c", "#1fbf9a", "#4d8dff", "#8b5cf6", "#ff8f5a", "#5ad1ff", "#ff9ad5"];
/** 研討會：長條與百分比只強調領先選項；圓餅圖才需要分辨每一塊 */
const PRO_LEAD = "var(--color-yellow)";
const PRO_BASE = "#8ea1b5";
/** 明暗交錯，3～8 個選項時相鄰色塊對色弱者也分得出來；調整順序前請重新檢查 */
const PRO_PIE = ["#8fbcf5", "#5f86c9", "#e0a458", "#2f9c86", "#f3cf8e", "#4fb99a", "#dbe3ec", "#c97b3a"];
const RATING_MAX = 5;

/** 大螢幕投票畫面：題目、即時結果（長條／圓餅／大字百分比／評分），右側掃碼投票 */
export default function PollScene({ data, qr, joinUrl }: { data: PollScreenData; qr: string; joinUrl: string }) {
  const left = useCountdown(data.closesAt, data.serverTime);
  const open = data.status === "open";
  const pollUrl = `${joinUrl.replace(/^https?:\/\//, "")}`;

  return (
    <>
      <section className="absolute left-16 right-[560px] top-[150px] bottom-16 flex flex-col rounded-[40px] border-[5px] border-white/15 bg-white/[0.06] p-10">
        <div className="flex items-start justify-between gap-6">
          <h1 className="text-[58px] font-black leading-[1.15] [text-wrap:balance] [text-shadow:0_6px_0_#1c1530]">{data.title}</h1>
          <StatusPill status={data.status} left={left} />
        </div>
        <p className="mt-3 text-[26px] font-bold text-white/60">
          {data.kind === "single" ? "單選" : data.kind === "multi" ? `複選・最多 ${data.maxChoices} 項` : `評分 1–${RATING_MAX} 分`}
        </p>
        <div className="relative mt-8 flex-1">
          {data.status === "draft" ? (
            <Preview data={data} note="主持人即將開放投票，請先掃碼準備" />
          ) : !data.tally ? (
            <Preview data={data} note={data.resultMode === "hidden" ? "結果由主辦單位另行公布" : open ? "投票進行中，截止後揭曉結果" : "結果即將揭曉…"} />
          ) : data.kind === "rating" ? (
            <RatingView ratings={data.tally.ratings} avg={data.tally.avg} total={data.total} />
          ) : data.chart === "pie" ? (
            <PieView data={data} counts={data.tally.counts} />
          ) : data.chart === "percent" ? (
            <PercentView data={data} counts={data.tally.counts} />
          ) : (
            <BarView data={data} counts={data.tally.counts} />
          )}
        </div>
      </section>

      <aside className="absolute right-16 top-[150px] bottom-16 flex w-[440px] flex-col items-center justify-between">
        <div className="w-full rounded-[36px] border-[5px] border-[#1c1530] bg-yellow px-6 py-5 text-center text-ink shadow-[0_10px_0_#1c1530]">
          <p className="text-[28px] font-black">已投票</p>
          <p className="font-display text-[120px] font-bold leading-none tracking-tight">
            <CountUp value={data.total} />
          </p>
          <p className="text-[24px] font-black">人</p>
        </div>
        {open || data.status === "draft" ? (
          <div className="flex flex-col items-center">
            <div className="rounded-[32px] border-[5px] border-[#1c1530] bg-white p-4 shadow-[0_10px_0_#1c1530]">
              <div style={{ width: 300, height: 300 }} className="[&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: qr }} />
            </div>
            <p className="mt-5 text-[32px] font-black">
              <E>📱 </E>掃碼投票
            </p>
            <p className="mt-1 max-w-[440px] truncate font-display text-lg text-white/60">{pollUrl}</p>
          </div>
        ) : (
          <div className="w-full rounded-[36px] border-[5px] border-[#1c1530] bg-pink px-6 py-8 text-center shadow-[0_10px_0_#1c1530]">
            <p className="emo text-[64px]">🎉</p>
            <p className="mt-2 text-[36px] font-black">投票結束</p>
            <p className="mt-1 text-[24px] font-bold text-white/85">感謝大家參與！</p>
          </div>
        )}
      </aside>
    </>
  );
}

function StatusPill({ status, left }: { status: PollScreenData["status"]; left: number | null }) {
  if (status === "closed")
    return <span className="shrink-0 rounded-full border-[4px] border-[#1c1530] bg-white px-6 py-2 text-[30px] font-black text-ink">已截止</span>;
  if (status === "draft")
    return <span className="shrink-0 rounded-full border-[4px] border-[#1c1530] bg-white/90 px-6 py-2 text-[30px] font-black text-ink">準備中</span>;
  return (
    <span
      className={cx(
        "shrink-0 rounded-full border-[4px] border-[#1c1530] px-6 py-2 font-display text-[34px] font-bold shadow-[0_6px_0_#1c1530]",
        left !== null && left <= 5 ? "animate-pulse bg-pink text-white" : "bg-mint text-white",
      )}
    >
      {left !== null ? <><E>⏱ </E>{left}<span className="ico"> 秒</span></> : <><E>● </E>投票中</>}
    </span>
  );
}

function Preview({ data, note }: { data: PollScreenData; note: string }) {
  const pro = useIsPro();
  return (
    <div className="flex h-full flex-col">
      {data.kind === "rating" ? (
        <p className="mt-6 text-center text-[140px] leading-none tracking-[0.15em]"><E>⭐⭐⭐⭐⭐</E>
          <span className="ico text-yellow">
            {Array.from({ length: RATING_MAX }, (_, i) => (
              <Icon key={i} name="star" />
            ))}
          </span>
        </p>
      ) : (
        <div className={cx("grid gap-5", data.options.length > 4 ? "grid-cols-2" : "grid-cols-1")}>
          {data.options.map((o, i) => (
            <div
              key={o.id}
              className="flex items-center gap-5 rounded-[28px] border-[4px] border-[#1c1530] px-7 py-5 text-[38px] font-black text-ink shadow-[0_6px_0_#1c1530]"
              style={{ background: pro ? "#e9eef3" : COLORS[i % COLORS.length] }}
            >
              <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full border-[4px] border-[#1c1530] bg-white font-display text-[28px]">
                {String.fromCharCode(65 + i)}
              </span>
              {o.emoji && <span>{o.emoji}</span>}
              <span className="truncate">{o.label}</span>
            </div>
          ))}
        </div>
      )}
      <p className="mt-auto text-center text-[34px] font-black text-white/80">{note}</p>
    </div>
  );
}

function shares(data: PollScreenData, counts: Record<string, number>, pro: false | "lead" | "pie") {
  // 複選時以投票人數為分母（各選項加總可超過 100%）
  const denom = Math.max(1, data.total);
  const rows = data.options.map((o, i) => ({ ...o, color: COLORS[i % COLORS.length], n: counts[o.id] ?? 0 }));
  const top = Math.max(0, ...rows.map((r) => r.n));
  return rows
    .map((r, i) => (pro ? { ...r, color: pro === "pie" ? PRO_PIE[i % PRO_PIE.length] : r.n === top && top > 0 ? PRO_LEAD : PRO_BASE } : r))
    .map((r) => ({ ...r, pct: Math.round((r.n / denom) * 100), lead: r.n === top && top > 0 }));
}

function BarView({ data, counts }: { data: PollScreenData; counts: Record<string, number> }) {
  const rows = shares(data, counts, useIsPro() && "lead");
  const max = Math.max(1, ...rows.map((r) => r.n));
  const compact = rows.length > 6;
  return (
    <ol className={cx("flex h-full flex-col justify-center", compact ? "gap-3" : "gap-6")}>
      {rows.map((r) => (
        <li key={r.id} className="grid grid-cols-[420px_1fr] items-center gap-6">
          <span className={cx("flex items-center gap-3 truncate font-black", compact ? "text-[30px]" : "text-[38px]")}>
            {r.lead && <span className="emo animate-wiggle">👑</span>}
            {r.emoji && <span>{r.emoji}</span>}
            <span className="truncate">{r.label}</span>
          </span>
          <span className={cx("relative rounded-full border-[4px] border-[#1c1530] bg-white/10", compact ? "h-[52px]" : "h-[70px]")}>
            <span
              className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-700 ease-out"
              style={{ width: `${r.n ? Math.max(5, (r.n / max) * 100) : 0}%`, background: r.color }}
            />
            <span className="absolute inset-y-0 right-2 flex items-center gap-3">
              <span className="emo font-display text-[30px] font-bold text-white [text-shadow:0_3px_0_#1c1530]">{r.n} 票</span>
              <span
                className={cx(
                  "rounded-full border-[3px] border-[#1c1530] bg-white px-4 font-display font-bold text-ink",
                  compact ? "text-[26px] leading-[38px]" : "text-[34px] leading-[50px]",
                )}
              >
                <span className="ico mr-3 text-[0.8em] font-medium">{r.n} 票</span>
                {r.pct}%
              </span>
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function PieView({ data, counts }: { data: PollScreenData; counts: Record<string, number> }) {
  const rows = shares(data, counts, useIsPro() && "pie");
  const sum = rows.reduce((a, r) => a + r.n, 0);
  const R = 200;
  const C = 2 * Math.PI * R;
  let acc = 0;
  return (
    <div className="flex h-full items-center gap-14">
      <svg viewBox="0 0 520 520" className="h-[520px] w-[520px] shrink-0 -rotate-90">
        <circle cx="260" cy="260" r={R} fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="110" />
        {sum > 0 &&
          rows.map((r) => {
            const len = (r.n / sum) * C;
            const el = (
              <circle
                key={r.id}
                cx="260"
                cy="260"
                r={R}
                fill="none"
                stroke={r.color}
                strokeWidth="110"
                strokeDasharray={`${len} ${C - len}`}
                strokeDashoffset={-acc}
                style={{ transition: "stroke-dasharray .7s ease-out, stroke-dashoffset .7s ease-out" }}
              />
            );
            acc += len;
            return el;
          })}
        <circle cx="260" cy="260" r="146" fill="none" stroke="#1c1530" strokeWidth="6" />
        <circle cx="260" cy="260" r="255" fill="none" stroke="#1c1530" strokeWidth="6" />
      </svg>
      <ul className="flex-1 space-y-4">
        {rows.map((r) => (
          <li key={r.id} className="flex items-center gap-4 text-[34px] font-black">
            <span className="h-10 w-10 shrink-0 rounded-xl border-[4px] border-[#1c1530]" style={{ background: r.color }} />
            <span className="flex-1 truncate">
              {r.lead && <E>👑 </E>}
              {r.emoji} {r.label}
            </span>
            <span className="font-display text-[40px]">{r.pct}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PercentView({ data, counts }: { data: PollScreenData; counts: Record<string, number> }) {
  const rows = shares(data, counts, useIsPro() && "lead");
  const cols = rows.length <= 2 ? rows.length : rows.length <= 4 ? 2 : 3;
  return (
    <div className="grid h-full gap-6" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {rows.map((r) => (
        <div
          key={r.id}
          className={cx(
            "flex flex-col items-center justify-center rounded-[32px] border-[5px] border-[#1c1530] p-4 text-ink shadow-[0_8px_0_#1c1530]",
            r.lead && "scale-[1.03]",
          )}
          style={{ background: r.color, transition: "transform .5s" }}
        >
          <p className="max-w-full truncate text-[34px] font-black">
            {r.lead && <E>👑 </E>}
            {r.emoji} {r.label}
          </p>
          <p className="font-display text-[120px] font-bold leading-none">
            <CountUp value={r.pct} />
            <span className="text-[56px]">%</span>
          </p>
          <p className="text-[26px] font-bold">{r.n} 票</p>
        </div>
      ))}
    </div>
  );
}

function RatingView({ ratings, avg, total }: { ratings: number[]; avg: number | null; total: number }) {
  const max = Math.max(1, ...ratings);
  return (
    <div className="flex h-full items-center gap-16">
      <div className="w-[420px] shrink-0 text-center">
        <p className="font-display text-[200px] font-bold leading-none text-yellow [text-shadow:0_10px_0_#1c1530]">{avg ?? "—"}</p>
        <p className="mt-2 text-[56px] tracking-[0.1em]">
          {Array.from({ length: RATING_MAX }, (_, i) => (
            <span key={i} className={i < Math.round(avg ?? 0) ? "" : "opacity-25 grayscale"}>
              <E>⭐</E>
              <span className="ico text-yellow">
                <Icon name="star" filled={i < Math.round(avg ?? 0)} />
              </span>
            </span>
          ))}
        </p>
        <p className="mt-3 text-[30px] font-bold text-white/70">{total} 人評分</p>
      </div>
      <ol className="flex-1 space-y-5">
        {Array.from({ length: RATING_MAX }, (_, i) => RATING_MAX - i).map((s) => {
          const n = ratings[s - 1] ?? 0;
          return (
            <li key={s} className="grid grid-cols-[110px_1fr_90px] items-center gap-5 text-[34px] font-black">
              <span>
                {s} <E i="star">⭐</E>
              </span>
              <span className="relative h-[54px] rounded-full border-[4px] border-[#1c1530] bg-white/10">
                <span
                  className="absolute inset-y-0 left-0 rounded-full bg-yellow transition-[width] duration-700 ease-out"
                  style={{ width: `${n ? Math.max(4, (n / max) * 100) : 0}%` }}
                />
              </span>
              <span className="text-right font-display">{n}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** 以伺服器時間計算剩餘秒數（大螢幕電腦時鐘可能不準） */
function useCountdown(closesAt: number | null, serverTime: number) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!closesAt) return;
    const base = Date.now();
    const tick = () => setLeft(Math.max(0, Math.ceil((closesAt - (serverTime + Date.now() - base)) / 1000)));
    tick();
    const t = setInterval(tick, 250);
    return () => clearInterval(t);
  }, [closesAt, serverTime]);
  return closesAt ? left : null;
}

function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / 600);
      setShown(Math.round(a + (value - a) * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(step);
      else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{shown.toLocaleString("zh-TW")}</>;
}
