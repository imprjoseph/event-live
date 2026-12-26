"use client";

import { useIsPro } from "@/components/tone";
import { E } from "@/components/icons";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Avatar, cx } from "@/components/ui";
import { avatarBg } from "@/lib/avatars";
import { api } from "@/lib/client-fetch";
import { POLL_MS, jitter } from "@/lib/poll-interval";
import type { Scene } from "@/db/schema";
import type { PhoneQuiz } from "@/server/quiz";

type Current = NonNullable<PhoneQuiz["current"]>;
const COLORS = ["bg-pink", "bg-sky", "bg-yellow", "bg-mint", "bg-grape", "bg-peach"];
const SHAPES = ["▲", "◆", "●", "■", "★", "♥"];

/**
 * 手機搶答：輕量輪詢版本號（出題、截止、公布都會遞增），有變動才重抓題目。
 * 大螢幕在問答／排行榜或有題目作答中時每 1.5 秒一次，其餘每 6 秒一次；
 * 倒數以伺服器時間校正，時間到本機立即鎖定。作答送出後不能更改，網路重試不會重複作答。
 */
export default function QuizApp({
  code,
  initial,
  initialVersion,
  initialScene,
  me,
}: {
  code: string;
  initial: PhoneQuiz;
  initialVersion: number;
  initialScene: Scene;
  me: { name: string; avatar: string };
}) {
  const [data, setData] = useState(initial);
  const [offline, setOffline] = useState(false);
  const version = useRef(initialVersion);
  const scene = useRef<Scene>(initialScene);
  const open = useRef(initial.current?.status === "open" || initial.current?.status === "ready");
  const skew = useRef(0);
  useEffect(() => {
    skew.current = initial.serverTime - Date.now();
  }, [initial.serverTime]);

  const load = useCallback(async () => {
    const r = await api<PhoneQuiz>(`/api/e/${code}/quiz`, { code, retries: 1 });
    if (r.ok) {
      skew.current = r.data.serverTime - Date.now();
      const live = r.data.current?.status === "open" || r.data.current?.status === "ready";
      open.current = live;
      setData((prev) => {
        // 新題目震動提醒（瀏覽器只允許使用者點過頁面後震動）
        if (r.data.current?.id !== prev.current?.id && live && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(80);
        return r.data;
      });
      setOffline(false);
    } else if (r.error.code === "network") setOffline(true);
  }, [code]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let lastFull = Date.now();
    const tick = async () => {
      if (document.visibilityState === "visible") {
        const r = await api<{ changed: boolean; version: number; scene?: Scene }>(`/api/e/${code}/state?v=${version.current}`, { code, retries: 0 });
        if (r.ok) {
          setOffline(false);
          if (r.data.changed) {
            version.current = r.data.version;
            if (r.data.scene) scene.current = r.data.scene;
            lastFull = Date.now();
            await load();
          } else if (Date.now() - lastFull > 15_000) {
            // 保險：每 15 秒完整更新一次分數與排名
            lastFull = Date.now();
            await load();
          }
        } else if (r.error.code === "network") setOffline(true);
      }
      if (!stopped) timer = setTimeout(tick, next());
    };
    const next = () => {
      const hot = open.current || scene.current.type === "quiz" || scene.current.type === "leaderboard";
      return jitter(hot ? POLL_MS.quiz.hot : POLL_MS.quiz.idle);
    };
    timer = setTimeout(tick, next());
    const onVis = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [code, load]);

  const cur = data.current;

  return (
    <div className="space-y-5">
      <section className="sticker flex items-center gap-4 bg-grape-soft p-4 animate-rise">
        <Avatar name={me.name} emoji={me.avatar} bg={avatarBg(me.avatar)} size={56} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-black">{me.name}</p>
          <p className="text-sm font-bold text-ink-soft">
            {data.me.rank ? `第 ${data.me.rank} 名 / ${data.me.players} 人` : "還沒有分數"}・答對 {data.me.correct} 題
          </p>
        </div>
        <p className="text-right">
          <span className="block font-display text-3xl font-bold leading-none">{data.me.score.toLocaleString("zh-TW")}</span>
          <span className="text-xs font-bold text-ink-soft">總分</span>
        </p>
      </section>

      {offline && <p className="rounded-2xl border-2 border-ink bg-white px-4 py-2 text-sm font-bold"><E i="wifi">📡</E> 連線不穩，正在重新連線…</p>}

      {!cur ? (
        <div className="sticker p-8 text-center">
          <p className="animate-wiggle text-6xl text-ink-soft"><E i="quiz">🧠</E></p>
          <p className="mt-3 text-xl font-black">等待主持人出題</p>
          <p className="mt-1 text-sm font-semibold text-ink-soft">題目出來時這裡會自動出現，請保持頁面開啟<E>，手指準備好</E>！</p>
        </div>
      ) : (
        <QuestionCard key={cur.id} code={code} q={cur} skew={skew} onAnswered={(mine) => setData((d) => (d.current ? { ...d, current: { ...d.current, mine } } : d))} />
      )}
    </div>
  );
}

function QuestionCard({
  code,
  q,
  skew,
  onAnswered,
}: {
  code: string;
  q: Current;
  skew: React.RefObject<number>;
  onAnswered: (mine: Current["mine"]) => void;
}) {
  const pro = useIsPro();
  const left = useCountdown(q.closesAt, skew);
  const readyLeft = useCountdown(q.opensAt, skew);
  // 預備倒數歸零即開放作答；作答倒數歸零即鎖定（伺服器另有寬限，晚到的封包仍會被接受）
  const base = q.status === "ready" && readyLeft === 0 ? "open" : q.status;
  const status = base === "open" && left === 0 ? "closed" : base;
  const [picked, setPicked] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (choice: string[]) => {
    if (pending || q.mine) return;
    setPending(true);
    setError(null);
    setPicked(choice);
    const r = await api<{ status: string; choice: string[]; elapsedMs: number }>(`/api/e/${code}/quiz/${q.id}`, {
      code,
      method: "POST",
      body: JSON.stringify({ choice }),
    });
    setPending(false);
    if (!r.ok) return setError(r.error.message);
    navigator.vibrate?.(50);
    onAnswered({ choice: r.data.choice, elapsedMs: r.data.elapsedMs });
  };

  const tap = (id: string) => {
    if (q.kind !== "multi") return send([id]);
    setError(null);
    setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  };

  const pct = left !== null ? Math.max(0, Math.min(100, (left / q.timeLimitSec) * 100)) : 0;
  const mine = new Set(q.mine?.choice ?? []);
  const correct = new Set(q.correct ?? []);
  const canAnswer = status === "open" && !q.mine;

  if (status === "ready") {
    return (
      <article className="sticker bg-yellow p-6 text-center animate-rise" aria-live="polite">
        <p className="inline-block rounded-full border-2 border-ink bg-grape px-3 py-0.5 text-sm font-black text-white">
          第 {q.number} 題 / 共 {q.of} 題・{q.points} 分
        </p>
        <p className="mt-4 text-xl font-black">準備好！題目即將出現</p>
        <p key={readyLeft} className="mt-2 font-display text-[96px] font-bold leading-none animate-pop">
          {readyLeft ?? "…"}
        </p>
        <p className="mt-3 text-sm font-bold text-ink-soft">倒數結束才開始計時，越快答對分數越高</p>
      </article>
    );
  }

  return (
    <article className="sticker space-y-4 bg-white p-5 animate-rise">
      <div className="flex items-center justify-between gap-3 text-sm font-black">
        <span className="rounded-full border-2 border-ink bg-grape px-3 py-0.5 text-white">
          第 {q.number} 題 / 共 {q.of} 題
        </span>
        <span className="text-ink-soft">
          {q.points} 分{q.kind === "multi" ? "・複選全對才得分" : ""}
        </span>
      </div>
      <h1 className="text-2xl font-black leading-snug">{q.prompt}</h1>

      {status === "open" && left !== null && (
        <div className="flex items-center gap-3">
          <div className="h-4 flex-1 overflow-hidden rounded-full border-2 border-ink bg-white">
            <div className={cx("h-full transition-[width] duration-200 ease-linear", left <= 5 ? "bg-pink" : "bg-mint")} style={{ width: `${pct}%` }} />
          </div>
          <span className={cx("w-12 text-right font-display text-2xl font-bold tabular-nums", left <= 5 && "animate-pulse text-pink")}>{left}</span>
        </div>
      )}

      <div className={cx("grid gap-3", q.options.length > 2 ? "grid-cols-2" : "grid-cols-1")}>
        {q.options.map((o, i) => {
          const on = canAnswer ? picked.includes(o.id) : mine.has(o.id);
          const isRight = correct.has(o.id);
          const revealed = status === "revealed";
          return (
            <button
              key={o.id}
              type="button"
              disabled={!canAnswer || pending}
              aria-pressed={on}
              onClick={() => tap(o.id)}
              className={cx(
                "focus-ring relative flex min-h-24 flex-col items-start justify-between gap-2 rounded-3xl border-[2.5px] border-ink p-3 text-left text-lg font-black transition-transform active:scale-[0.97] disabled:cursor-default",
                revealed
                  ? isRight
                    ? "bg-mint text-white"
                    : "bg-white text-ink/40"
                  : pro
                    ? on
                      ? "bg-pink text-white"
                      : canAnswer
                        ? "bg-white text-ink"
                        : "bg-white text-ink/40"
                    : canAnswer || on
                      ? `${COLORS[i % COLORS.length]} ${i % COLORS.length === 2 ? "text-ink" : "text-white"}` : "bg-white text-ink/40",
                on && !pro && "ring-4 ring-ink ring-offset-2",
                canAnswer && "shadow-[0_5px_0_#2b2140]",
              )}
            >
              <span className="text-xl" aria-hidden>
                {revealed && isRight ? "✓" : pro ? String.fromCharCode(65 + i) : SHAPES[i % SHAPES.length]}
              </span>
              <span className="leading-snug">{o.label}</span>
              {on && !canAnswer && <span className="absolute right-3 top-2 text-xs font-black">你的答案</span>}
            </button>
          );
        })}
      </div>

      {canAnswer && q.kind === "multi" && (
        <button type="button" disabled={pending || !picked.length} onClick={() => send(picked)} className="btn block w-full bg-pink text-white disabled:opacity-60">
          {pending ? "送出中…" : `送出答案（已選 ${picked.length}）`}
        </button>
      )}
      {canAnswer && q.kind !== "multi" && <p className="text-center text-sm font-bold text-ink-soft">{pending ? "送出中…" : "點一下就送出，不能更改喔！"}</p>}
      {error && <Alert>{error}</Alert>}

      <Result q={q} status={status} />
    </article>
  );
}

function Result({ q, status }: { q: Current; status: Current["status"] }) {
  const pro = useIsPro();
  if (status === "open" && q.mine)
    return (
      <p className="rounded-2xl bg-sky-soft px-4 py-3 text-center font-black animate-pop">
        <E i="check">✅</E> 已作答（{(q.mine.elapsedMs / 1000).toFixed(1)} 秒）・等待公布答案<E> 👀</E>
      </p>
    );
  if (status === "closed")
    return (
      <p className="rounded-2xl bg-yellow-soft px-4 py-3 text-center font-black">
        <E i="clock">⏰</E> 時間到！{q.mine ? "等待主持人公布答案…" : "這題沒有作答到，下一題加油！"}
      </p>
    );
  if (status !== "revealed") return null;
  if (!q.mine) return <p className="rounded-2xl bg-cream px-4 py-3 text-center font-black">這題沒有作答，下一題加油<E> 💪</E></p>;
  return q.mine.isCorrect ? (
    <div className="rounded-3xl border-[2.5px] border-ink bg-mint px-4 py-4 text-center text-white animate-pop">
      <p className="emo text-4xl">🎉</p>
      <p className="mt-1 text-2xl font-black">答對了！</p>
      <p className="font-display text-3xl font-bold">+{q.mine.score}</p>
      <p className="text-sm font-bold text-white/85">{(q.mine.elapsedMs / 1000).toFixed(1)} 秒作答</p>
    </div>
  ) : (
    <div className="rounded-3xl border-[2.5px] border-ink bg-pink-soft px-4 py-4 text-center animate-pop">
      <p className="emo text-4xl">😵</p>
      <p className="mt-1 text-2xl font-black">{pro ? "答錯了" : "差一點！"}</p>
      <p className="text-sm font-bold text-ink-soft">正確答案已標成綠色，{pro ? "請參考" : "下一題扳回一城"}</p>
    </div>
  );
}

function useCountdown(closesAt: number | null, skew: React.RefObject<number>) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!closesAt) return;
    const tick = () => setLeft(Math.max(0, Math.ceil((closesAt - (Date.now() + skew.current)) / 1000)));
    tick();
    const id = setInterval(tick, 200);
    return () => clearInterval(id);
  }, [closesAt, skew]);
  return closesAt ? left : null;
}
