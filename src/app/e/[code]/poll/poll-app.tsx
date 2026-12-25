"use client";

import { E, Icon } from "@/components/icons";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, cx } from "@/components/ui";
import { api } from "@/lib/client-fetch";
import { POLL_MS, jitter } from "@/lib/poll-interval";
import type { PhonePoll } from "@/server/polls";

type Data = { serverTime: number; polls: PhonePoll[] };
type Results = NonNullable<PhonePoll["results"]>;
const RATING_MAX = 5;

/**
 * 手機投票：有開放中的投票時每 4 秒抓完整資料（含即時票數）；沒有時每 6 秒只檢查版本號，
 * 主持人開始或截止投票（版本號遞增）才重抓。頁面在背景時暫停。
 * 送出中按鈕停用，伺服器也以唯一約束保證一人一票，所以網路重試不會重複計票。
 */
export default function PollApp({
  code,
  initial,
  initialVersion,
  focus,
}: {
  code: string;
  initial: Data;
  initialVersion: number;
  focus: string | null;
}) {
  const [data, setData] = useState(initial);
  const [offline, setOffline] = useState(false);
  // 以伺服器時間校正倒數（手機時鐘可能不準）
  const skew = useRef(0);
  useEffect(() => {
    skew.current = initial.serverTime - Date.now();
  }, [initial.serverTime]);

  const load = useCallback(async () => {
    const r = await api<Data>(`/api/e/${code}/polls`, { code, retries: 1 });
    if (r.ok) {
      skew.current = r.data.serverTime - Date.now();
      setData(r.data);
      setOffline(false);
    } else if (r.error.code === "network") setOffline(true);
  }, [code]);

  const version = useRef(initialVersion);
  const anyOpen = useRef(initial.polls.some((p) => p.status === "open"));
  useEffect(() => {
    anyOpen.current = data.polls.some((p) => p.status === "open");
  }, [data]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const tick = async () => {
      if (document.visibilityState === "visible") {
        if (anyOpen.current) await load();
        else {
          const r = await api<{ changed: boolean; version: number }>(`/api/e/${code}/state?v=${version.current}`, { code, retries: 0 });
          if (r.ok) {
            setOffline(false);
            if (r.data.changed) {
              version.current = r.data.version;
              await load();
            }
          } else if (r.error.code === "network") setOffline(true);
        }
      }
      if (!stopped) timer = setTimeout(tick, jitter(anyOpen.current ? POLL_MS.poll.hot : POLL_MS.poll.idle));
    };
    timer = setTimeout(tick, jitter(anyOpen.current ? POLL_MS.poll.hot : POLL_MS.poll.idle));
    const onVis = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [code, load]);

  useEffect(() => {
    if (focus) document.getElementById(`poll-${focus}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focus]);

  const update = (id: string, patch: Partial<PhonePoll>) =>
    setData((d) => ({ ...d, polls: d.polls.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));

  const open = data.polls.filter((p) => p.status === "open");
  const closed = data.polls.filter((p) => p.status !== "open");

  return (
    <div className="space-y-5">
      {offline && <p className="rounded-2xl border-2 border-ink bg-white px-4 py-2 text-sm font-bold"><E i="wifi">📡</E> 連線不穩，正在重新連線…</p>}
      {open.length === 0 && (
        <div className="sticker p-8 text-center">
          <p className="text-5xl text-ink-soft"><E i="clock">⏳</E></p>
          <p className="mt-3 text-lg font-black">目前沒有開放中的投票</p>
          <p className="mt-1 text-sm font-semibold text-ink-soft">主持人開始投票後，這裡會自動出現，請保持頁面開啟</p>
        </div>
      )}
      {open.map((p) => (
        <PollCard key={p.id} code={code} poll={p} skew={skew} onVoted={(patch) => update(p.id, patch)} />
      ))}
      {closed.length > 0 && (
        <section className="space-y-3">
          <h2 className="px-1 text-lg font-black">已截止</h2>
          {closed.map((p) => (
            <PollCard key={p.id} code={code} poll={p} skew={skew} onVoted={() => {}} />
          ))}
        </section>
      )}
    </div>
  );
}

function PollCard({
  code,
  poll,
  skew,
  onVoted,
}: {
  code: string;
  poll: PhonePoll;
  skew: React.RefObject<number>;
  onVoted: (patch: Partial<PhonePoll>) => void;
}) {
  const isOpen = poll.status === "open";
  const [editing, setEditing] = useState(!poll.myVote);
  const [picked, setPicked] = useState<string[]>(poll.myVote?.optionIds ?? []);
  const [rating, setRating] = useState<number>(poll.myVote?.rating ?? 0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justVoted, setJustVoted] = useState(false);
  const left = useCountdown(poll.closesAt, skew);

  const voted = !!poll.myVote;
  const showForm = isOpen && (!voted || (editing && poll.allowChange));

  const toggle = (id: string) => {
    setError(null);
    if (poll.kind === "single") return setPicked([id]);
    setPicked((cur) => {
      if (cur.includes(id)) return cur.filter((x) => x !== id);
      if (cur.length >= poll.maxChoices) {
        setError(`最多選 ${poll.maxChoices} 個`);
        return cur;
      }
      return [...cur, id];
    });
  };

  const submit = async () => {
    if (pending) return;
    if (poll.kind === "rating" ? !rating : !picked.length) return setError(poll.kind === "rating" ? "請點選分數" : "請先選擇");
    setPending(true);
    setError(null);
    const r = await api<{ status: string; vote: PhonePoll["myVote"]; results: Results | null }>(`/api/e/${code}/polls/${poll.id}`, {
      code,
      method: "POST",
      body: JSON.stringify(poll.kind === "rating" ? { rating } : { optionIds: picked }),
    });
    setPending(false);
    if (!r.ok) return setError(r.error.message);
    navigator.vibrate?.(60);
    setJustVoted(true);
    setEditing(false);
    onVoted({ myVote: r.data.vote, results: r.data.results ?? poll.results });
  };

  return (
    <article id={`poll-${poll.id}`} className={cx("sticker scroll-mt-4 space-y-4 p-5", isOpen ? "bg-white" : "bg-cream")}>
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-xl font-black leading-snug">{poll.title}</h3>
        {isOpen ? (
          <span className="shrink-0 rounded-full border-2 border-ink bg-pink px-2 py-0.5 text-xs font-black text-white">
            {left !== null ? <><E>⏱ </E>{left}<span className="ico"> 秒</span><span className="emo">s</span></> : "投票中"}
          </span>
        ) : (
          <span className="shrink-0 rounded-full border-2 border-ink bg-white px-2 py-0.5 text-xs font-bold">已截止</span>
        )}
      </div>

      {showForm ? (
        <>
          <p className="text-sm font-bold text-ink-soft">
            {poll.kind === "single" ? "選一個" : poll.kind === "multi" ? `可選 ${poll.maxChoices} 個` : `給 1–${RATING_MAX} 分`}
            {poll.allowChange ? "・截止前可以改" : "・送出後不能更改"}
          </p>
          {poll.kind === "rating" ? (
            <div className="flex justify-between gap-1" role="radiogroup" aria-label="評分">
              {Array.from({ length: RATING_MAX }, (_, i) => i + 1).map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={rating === n}
                  aria-label={`${n} 分`}
                  onClick={() => {
                    setRating(n);
                    setError(null);
                  }}
                  className={cx("focus-ring text-5xl transition-transform active:scale-90", n <= rating ? "scale-110" : "opacity-30 grayscale")}
                >
                  <span className="emo">⭐</span>
                  <span className="ico text-pink">
                    <Icon name="star" filled={n <= rating} />
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              {poll.options.map((o) => {
                const on = picked.includes(o.id);
                return (
                  <button
                    key={o.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(o.id)}
                    className={cx(
                      "focus-ring flex min-h-14 w-full items-center gap-3 rounded-2xl border-[2.5px] border-ink px-4 py-3 text-left text-lg font-bold transition-transform active:scale-[0.98]",
                      on ? "bg-sky text-white shadow-[0_4px_0_#2b2140]" : "bg-white",
                    )}
                  >
                    <span
                      className={cx(
                        "grid h-7 w-7 shrink-0 place-items-center border-2 border-ink text-sm",
                        poll.kind === "single" ? "rounded-full" : "rounded-lg",
                        on ? "bg-yellow text-ink" : "bg-white",
                      )}
                      aria-hidden
                    >
                      {on ? "✓" : ""}
                    </span>
                    {o.emoji && <span aria-hidden>{o.emoji}</span>}
                    <span className="flex-1">{o.label}</span>
                  </button>
                );
              })}
            </div>
          )}
          {error && <Alert>{error}</Alert>}
          <button type="button" onClick={submit} disabled={pending} className="btn block w-full bg-pink text-white disabled:opacity-60">
            {pending ? "送出中…" : voted ? "更新我的選擇" : <>送出投票<E> 🗳️</E></>}
          </button>
        </>
      ) : (
        <>
          {voted && (
            <p className={cx("rounded-2xl bg-mint-soft px-4 py-2 font-black", justVoted && "animate-pop")}>
              <E i="check">✅</E> 已投票
              {poll.kind === "rating" && (
                <>
                  ：<E>{"⭐".repeat(poll.myVote!.rating ?? 0)}</E>
                  <span className="ico">{poll.myVote!.rating} 分</span>
                </>
              )}
              {isOpen && poll.allowChange && (
                <button type="button" onClick={() => setEditing(true)} className="ml-2 text-sm font-bold text-ink-soft underline">
                  修改
                </button>
              )}
            </p>
          )}
          {!voted && !isOpen && <p className="font-bold text-ink-soft">你沒有參與這題投票</p>}
          {poll.results ? (
            <ResultBars poll={poll} results={poll.results} />
          ) : (
            <p className="text-sm font-semibold text-ink-soft">
              {poll.resultMode === "hidden" ? "結果由主辦單位統一公布" : <>截止後公布結果，請看大螢幕<E> 👀</E></>}
            </p>
          )}
        </>
      )}
    </article>
  );
}

function ResultBars({ poll, results }: { poll: PhonePoll; results: Results }) {
  if (poll.kind === "rating") {
    const max = Math.max(1, ...results.ratings);
    return (
      <div className="space-y-2">
        <p className="font-bold">
          平均 <span className="font-display text-3xl">{results.avg ?? "—"}</span> 分・{results.total} 人評分
        </p>
        {[...results.ratings].map((n, i) => ({ n, s: i + 1 })).reverse().map(({ n, s }) => (
          <div key={s} className="flex items-center gap-2 text-sm font-bold">
            <span className="w-10 shrink-0">{s} <E i="star">⭐</E></span>
            <div className="h-4 flex-1 overflow-hidden rounded-full border-2 border-ink bg-white">
              <div className="h-full bg-yellow transition-[width] duration-700" style={{ width: `${(n / max) * 100}%` }} />
            </div>
            <span className="w-8 text-right tabular-nums">{n}</span>
          </div>
        ))}
      </div>
    );
  }
  const total = Math.max(1, results.total);
  const mine = new Set(poll.myVote?.optionIds ?? []);
  const top = Math.max(0, ...poll.options.map((o) => results.counts[o.id] ?? 0));
  return (
    <div className="space-y-2">
      {poll.options.map((o) => {
        const n = results.counts[o.id] ?? 0;
        const pct = Math.round((n / total) * 100);
        return (
          <div key={o.id}>
            <div className="flex justify-between text-sm font-bold">
              <span>
                {o.emoji} {o.label} {mine.has(o.id) && <span className="text-pink">（你的選擇）</span>}
              </span>
              <span className="tabular-nums">{pct}%</span>
            </div>
            <div className="mt-1 h-4 overflow-hidden rounded-full border-2 border-ink bg-white">
              <div
                className={cx("h-full transition-[width] duration-700", n === top && n > 0 ? "bg-pink" : "bg-sky")}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      })}
      <p className="text-right text-xs font-bold text-ink-soft">共 {results.total} 人投票</p>
    </div>
  );
}

function useCountdown(closesAt: number | null, skew: React.RefObject<number>) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!closesAt) return;
    const tick = () => setLeft(Math.max(0, Math.ceil((closesAt - (Date.now() + skew.current)) / 1000)));
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [closesAt, skew]);
  return closesAt ? left : null;
}
