"use client";

import { E, Icon } from "@/components/icons";
import { useIsPro } from "@/components/tone";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Scene } from "@/db/schema";
import type { RealtimeMessage, WallParticipant } from "@/lib/realtime-types";
import type { ScreenSnapshot } from "@/server/screen";
import { avatarBg } from "@/lib/avatars";
import { LogoMark, MODE_EMOJI, MODE_LABEL, cx } from "@/components/ui";
import DrawScene, { type DrawPlay } from "./draw-scene";
import PollScene from "./poll-scene";
import { LeaderboardScene, QuizScene } from "./quiz-scene";

const W = 1920;
const H = 1080;
const WALL_MAX = 60;

type Props = {
  code: string;
  token: string;
  initial: ScreenSnapshot;
  joinUrl: string;
  qr: string;
  pollUrl: string;
  pollQr: string;
  quizUrl: string;
  quizQr: string;
};

export default function ScreenApp({ code, token, initial, joinUrl, qr, pollUrl, pollQr, quizUrl, quizQr }: Props) {
  const [snap, setSnap] = useState(initial);
  const [conn, setConn] = useState<"live" | "reconnecting">("live");
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<WallParticipant | null>(null);
  const [bumped, setBumped] = useState<string | null>(null);
  const [play, setPlay] = useState<DrawPlay>(null);

  const refresh = useCallback(async () => {
    try {
      const r = await fetch(`/api/screen/${code}/snapshot?t=${encodeURIComponent(token)}`, { cache: "no-store" });
      const j = await r.json();
      if (j.ok) setSnap(j.data);
    } catch {
      // 網路暫時中斷：保留目前畫面，稍後由 SSE 重連或輪詢補上
    }
  }, [code, token]);

  /* 投票：只重抓計票（比整份快照輕）。湧入時合併成每 0.5 秒最多一次 */
  const pollId = snap.scene.type === "poll" ? snap.scene.pollId : null;
  const pollTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const refreshPoll = useCallback(() => {
    if (!pollId || pollTimer.current) return;
    pollTimer.current = setTimeout(async () => {
      pollTimer.current = undefined;
      try {
        const r = await fetch(`/api/screen/${code}/poll?t=${encodeURIComponent(token)}&id=${pollId}`, { cache: "no-store" });
        const j = await r.json();
        if (j.ok) setSnap((s) => (s.scene.type === "poll" && s.scene.pollId === j.data.id ? { ...s, poll: j.data } : s));
      } catch {
        // 保留目前畫面，下一輪再試
      }
    }, 500);
  }, [code, token, pollId]);
  const pollStatus = snap.poll?.status;
  const pollCloses = snap.poll?.closesAt ?? null;
  const pollServerTime = snap.poll?.serverTime ?? 0;
  useEffect(() => {
    if (!pollId) return;
    // 推播每台伺服器每秒最多一次，另每 3 秒補抓一次，確保最後幾票也會顯示
    const t = setInterval(refreshPoll, pollStatus === "open" ? 3000 : 15000);
    // 倒數結束時立即更新為「已截止」
    const end = pollCloses ? setTimeout(refreshPoll, Math.max(300, pollCloses - pollServerTime + 400)) : undefined;
    return () => {
      clearInterval(t);
      clearTimeout(end);
    };
  }, [pollId, pollStatus, pollCloses, pollServerTime, refreshPoll]);

  /* 問答：只重抓題目狀態與作答人數；湧入時合併成每 0.5 秒最多一次 */
  const quizId = snap.scene.type === "quiz" ? snap.scene.questionId : null;
  const quizTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const refreshQuiz = useCallback(
    (delay = 500) => {
      if (!quizId || quizTimer.current) return;
      quizTimer.current = setTimeout(async () => {
        quizTimer.current = undefined;
        try {
          const r = await fetch(`/api/screen/${code}/quiz?t=${encodeURIComponent(token)}&id=${quizId}`, { cache: "no-store" });
          const j = await r.json();
          if (j.ok) setSnap((s) => (s.scene.type === "quiz" && s.scene.questionId === j.data.id ? { ...s, quiz: j.data } : s));
        } catch {
          // 保留目前畫面，下一輪再試
        }
      }, delay);
    },
    [code, token, quizId],
  );
  const quizStatus = snap.quiz?.status;
  const quizCloses = snap.quiz?.closesAt ?? null;
  const quizServerTime = snap.quiz?.serverTime ?? 0;
  const quizOpens = snap.quiz?.opensAt ?? null;
  useEffect(() => {
    if (!quizId) return;
    // 作答中每 2 秒補抓作答人數；預備倒數結束、作答倒數結束時立即更新
    const t = setInterval(() => refreshQuiz(), quizStatus === "open" || quizStatus === "ready" ? 2000 : 15000);
    const start = quizOpens ? setTimeout(() => refreshQuiz(0), Math.max(300, quizOpens - quizServerTime + 400)) : undefined;
    const end = quizCloses ? setTimeout(() => refreshQuiz(0), Math.max(300, quizCloses - quizServerTime + 400)) : undefined;
    return () => {
      clearInterval(t);
      clearTimeout(start);
      clearTimeout(end);
    };
  }, [quizId, quizStatus, quizCloses, quizOpens, quizServerTime, refreshQuiz]);

  const onLeaderboard = snap.scene.type === "leaderboard";
  const refreshBoard = useCallback(async () => {
    try {
      const r = await fetch(`/api/screen/${code}/leaderboard?t=${encodeURIComponent(token)}`, { cache: "no-store" });
      const j = await r.json();
      if (j.ok) setSnap((s) => ({ ...s, leaderboard: j.data }));
    } catch {
      // 保留目前畫面
    }
  }, [code, token]);

  /* 動態報到碼：到期時重抓快照取得新碼（只在簽到牆畫面） */
  const onsiteExpires = snap.scene.type === "checkin" ? snap.onsite?.expiresAt : null;
  const onsiteServerTime = snap.onsite?.serverTime ?? 0;
  useEffect(() => {
    if (!onsiteExpires) return;
    // 以伺服器時間計算剩餘秒數，避免大螢幕電腦時鐘不準
    const t = setTimeout(refresh, Math.max(500, onsiteExpires - onsiteServerTime + 200));
    return () => clearTimeout(t);
  }, [onsiteExpires, onsiteServerTime, refresh]);

  const pollEvent = useRef<(id: string) => void>(() => {});
  useEffect(() => {
    pollEvent.current = (id: string) => {
      if (id === pollId) refreshPoll();
    };
  }, [pollId, refreshPoll]);
  const quizEvent = useRef<{ quiz: (id: string) => void; board: () => void }>({ quiz: () => {}, board: () => {} });
  useEffect(() => {
    quizEvent.current = {
      quiz: (id: string) => {
        if (id === quizId) refreshQuiz();
      },
      board: () => {
        if (onLeaderboard) refreshBoard();
      },
    };
  }, [quizId, refreshQuiz, onLeaderboard, refreshBoard]);

  /* SSE 即時事件；斷線自動重連並補抓 snapshot。SSE 失敗時每 5 秒輪詢備援。 */
  useEffect(() => {
    let es: EventSource | null = null;
    let poll: ReturnType<typeof setInterval> | undefined;
    let first = true;
    // 新簽到提示佇列：一次顯示一位，湧入時加速、最多排 6 位
    const queue: WallParticipant[] = [];
    let busy = false;
    let toastTimer: ReturnType<typeof setTimeout> | undefined;
    let bumpTimer: ReturnType<typeof setTimeout> | undefined;
    const nextToast = () => {
      const p = queue.shift();
      if (!p) {
        busy = false;
        setToast(null);
        return;
      }
      busy = true;
      setToast(p);
      toastTimer = setTimeout(nextToast, queue.length > 3 ? 900 : 2200);
    };
    const connect = () => {
      es = new EventSource(`/api/screen/${code}/stream?t=${encodeURIComponent(token)}`);
      es.onmessage = (ev) => {
        const msg = JSON.parse(ev.data) as RealtimeMessage;
        switch (msg.type) {
          case "hello":
            setConn("live");
            clearInterval(poll);
            poll = undefined;
            if (!first) refresh();
            first = false;
            break;
          case "checkin.created": {
            const p = msg.payload.participant;
            setSnap((s) =>
              s.wall.some((w) => w.id === p.id)
                ? s
                : { ...s, count: Math.max(s.count, msg.payload.count), wall: [p, ...s.wall].slice(0, WALL_MAX) },
            );
            setFresh((f) => new Set(f).add(p.id));
            setTimeout(() => setFresh((f) => {
              const n = new Set(f);
              n.delete(p.id);
              return n;
            }), 2500);
            if (queue.length < 6) queue.push(p);
            if (!busy) nextToast();
            break;
          }
          case "scene.changed":
            setSnap((s) => ({ ...s, scene: msg.payload.scene, version: msg.v || s.version }));
            // 抽獎、投票畫面需要額外資料，切換時重抓快照
            if (["draw", "poll", "quiz", "leaderboard"].includes(msg.payload.scene.type)) refresh();
            break;
          case "poll.tally":
            pollEvent.current(msg.payload.pollId);
            break;
          case "quiz.updated":
            quizEvent.current.quiz(msg.payload.questionId);
            break;
          case "leaderboard.updated":
            quizEvent.current.board();
            break;
          case "draw.result": {
            const drawId = msg.payload.drawId;
            // 先取得得主資料，再開始播放動畫，確保動畫結束時名單已就緒
            refresh().then(() => setPlay({ drawId }));
            break;
          }
          case "draw.revoked":
            refresh();
            break;
          case "onsite.verified":
            setSnap((s) => (s.onsite ? { ...s, onsite: { ...s.onsite, verified: Math.max(s.onsite.verified, msg.payload.count) } } : s));
            break;
          case "event.updated":
            refresh();
            break;
          case "stamp.awarded": {
            const { boothId, completed } = msg.payload;
            setSnap((s) =>
              s.booths
                ? {
                    ...s,
                    booths: {
                      ...s.booths,
                      totalStamps: s.booths.totalStamps + 1,
                      completed: s.booths.completed + (completed ? 1 : 0),
                      booths: s.booths.booths
                        .map((b) => (b.id === boothId ? { ...b, visits: b.visits + 1 } : b))
                        .sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name, "zh-Hant")),
                    },
                  }
                : s,
            );
            setBumped(boothId);
            clearTimeout(bumpTimer);
            bumpTimer = setTimeout(() => setBumped(null), 1600);
            break;
          }
        }
      };
      es.onerror = () => {
        setConn("reconnecting");
        poll ??= setInterval(refresh, 5000);
      };
    };
    connect();
    return () => {
      es?.close();
      clearInterval(poll);
      clearTimeout(toastTimer);
      clearTimeout(bumpTimer);
    };
  }, [code, token, refresh]);

  return (
    <Stage theme={snap.event.themeColor}>
      <TopBar snap={snap} conn={conn} />
      <SceneView
        scene={snap.scene}
        snap={snap}
        fresh={fresh}
        joinUrl={joinUrl}
        qr={qr}
        bumped={bumped}
        play={play}
        pollUrl={pollUrl}
        pollQr={pollQr}
        quizUrl={quizUrl}
        quizQr={quizQr}
      />
      {toast && <JoinToast key={toast.id} p={toast} />}
    </Stage>
  );
}

/* ------------------------------------------------------------------ */
/* 16:9 舞台：固定 1920×1080 版面，依視窗等比縮放                         */
/* ------------------------------------------------------------------ */

function Stage({ theme, children }: { theme: string; children: React.ReactNode }) {
  const [fit, setFit] = useState({ scale: 0, left: 0, top: 0 });
  const [showFs, setShowFs] = useState(true);
  useEffect(() => {
    const onResize = () => {
      const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
      setFit({ scale, left: (window.innerWidth - W * scale) / 2, top: (window.innerHeight - H * scale) / 2 });
    };
    onResize();
    window.addEventListener("resize", onResize);
    let t = setTimeout(() => setShowFs(false), 4000);
    const move = () => {
      setShowFs(true);
      clearTimeout(t);
      t = setTimeout(() => setShowFs(false), 2500);
    };
    window.addEventListener("mousemove", move);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("mousemove", move);
      clearTimeout(t);
    };
  }, []);

  const toggleFs = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.();
  };

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#1c1530] in-data-stage:bg-[#0b1420]" style={{ cursor: showFs ? "default" : "none" }}>
      <div
        className="stage-bg absolute overflow-hidden text-white"
        style={{
          width: W,
          height: H,
          left: fit.left,
          top: fit.top,
          transformOrigin: "0 0",
          transform: `scale(${fit.scale})`,
          opacity: fit.scale ? 1 : 0,
          background: `radial-gradient(1200px 700px at 15% 10%, ${theme}55, transparent 60%), radial-gradient(900px 600px at 95% 100%, #4d8dff44, transparent 60%), #2b2140`,
          ["--theme" as string]: theme,
        }}
      >
        <StageDeco />
        {children}
      </div>
      <button
        onClick={toggleFs}
        className={cx(
          "btn fixed bottom-5 right-5 bg-white !min-h-11 !text-base text-ink transition-opacity",
          showFs ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      >
        <E i="screen">⛶</E> 全螢幕
      </button>
    </div>
  );
}

function StageDeco() {
  const dots = [
    { x: 80, y: 980, s: 28, c: "#ffc93c", d: 0 },
    { x: 1840, y: 160, s: 22, c: "#1fbf9a", d: 1 },
    { x: 960, y: 1030, s: 18, c: "#ff5a7a", d: 2 },
    { x: 1700, y: 1000, s: 26, c: "#8b5cf6", d: 0.5 },
    { x: 40, y: 260, s: 20, c: "#4d8dff", d: 1.5 },
  ];
  return (
    <div aria-hidden className="deco pointer-events-none absolute inset-0">
      <div className="absolute inset-0 opacity-[0.07]" style={{ backgroundImage: "radial-gradient(#fff 2px, transparent 2px)", backgroundSize: "36px 36px" }} />
      {dots.map((d, i) => (
        <span
          key={i}
          className="absolute animate-float rounded-full border-[3px] border-[#1c1530]"
          style={{ left: d.x, top: d.y, width: d.s, height: d.s, background: d.c, animationDelay: `${d.d}s` }}
        />
      ))}
    </div>
  );
}

function TopBar({ snap, conn }: { snap: ScreenSnapshot; conn: "live" | "reconnecting" }) {
  const pro = useIsPro();
  // 研討會待機畫面本身就是封面，不重複顯示活動名稱
  if (pro && snap.scene.type === "idle") return null;
  return (
    <header className="absolute inset-x-0 top-0 flex h-[110px] items-center justify-between px-16">
      <div className="flex items-center gap-5">
        {snap.event.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={snap.event.logoUrl} alt="" className="h-14 w-auto rounded-xl bg-white p-1.5" />
        ) : (
          <LogoMark size={56} />
        )}
        <div>
          <p className="text-[34px] font-black leading-tight">{snap.event.name}</p>
          <p className="text-xl font-bold text-white/60">
            {pro ? (
              snap.event.venue
            ) : (
              <>
                {MODE_EMOJI[snap.event.mode]} {MODE_LABEL[snap.event.mode]}
                {snap.event.venue && ` · ${snap.event.venue}`}
              </>
            )}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-3 rounded-full bg-white/10 px-5 py-2 text-xl font-bold">
        <span className={cx("h-3.5 w-3.5 rounded-full", conn === "live" ? "bg-mint in-data-stage:bg-[#5fd0a8]" : "animate-pulse bg-yellow")} />
        {conn === "live" ? (pro ? "即時連線" : "LIVE") : "重新連線中"}
      </div>
    </header>
  );
}

/* ------------------------------------------------------------------ */
/* 場景                                                                 */
/* ------------------------------------------------------------------ */

function SceneView(props: {
  scene: Scene;
  snap: ScreenSnapshot;
  fresh: Set<string>;
  joinUrl: string;
  qr: string;
  bumped: string | null;
  play: DrawPlay;
  pollUrl: string;
  pollQr: string;
  quizUrl: string;
  quizQr: string;
}) {
  switch (props.scene.type) {
    case "quiz":
      return props.snap.quiz && props.snap.quiz.id === props.scene.questionId ? (
        <QuizScene key={props.scene.questionId} data={props.snap.quiz} qr={props.quizQr} joinUrl={props.quizUrl} />
      ) : (
        <Loading />
      );
    case "leaderboard":
      return props.snap.leaderboard ? <LeaderboardScene data={props.snap.leaderboard} /> : <Loading />;
    case "poll":
      return props.snap.poll && props.snap.poll.id === props.scene.pollId ? (
        <PollScene data={props.snap.poll} qr={props.pollQr} joinUrl={props.pollUrl} />
      ) : (
        <Loading />
      );
    case "draw":
      return props.snap.draw && props.snap.draw.prize.id === props.scene.prizeId ? (
        <DrawScene key={props.scene.prizeId} data={props.snap.draw} play={props.play} />
      ) : (
        <Loading />
      );
    case "stamps":
      return props.snap.booths ? <BoothRanking stats={props.snap.booths} bumped={props.bumped} /> : <ComingSoon label="攤位集章未開放" />;
    case "checkin":
      return <CheckinWall {...props} />;
    case "idle":
      return <IdleScene {...props} />;
    default:
      return <ComingSoon label="畫面" />;
  }
}

function JoinPanel({ joinUrl, qr, size = 360, label = "掃碼立即加入" }: { joinUrl: string; qr: string; size?: number; label?: string }) {
  return (
    <div className="flex flex-col items-center">
      <div className="rounded-[36px] border-[5px] border-[#1c1530] bg-white p-5 shadow-[0_10px_0_#1c1530]">
        <div style={{ width: size, height: size }} className="[&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: qr }} />
      </div>
      <p className="mt-6 text-[30px] font-black">
        <E>📱 </E>
        {label}
      </p>
      <p className="mt-1 font-display text-xl text-white/60">{joinUrl.replace(/^https?:\/\//, "")}</p>
    </div>
  );
}

/** 簽到牆上的報到碼。動態碼顯示倒數條，到期由上層重抓快照換新碼 */
function OnsiteCodeCard({ code, expiresAt, serverTime }: { code: string; expiresAt: number | null; serverTime: number }) {
  const [now, setNow] = useState(serverTime);
  useEffect(() => {
    if (!expiresAt) return;
    const base = Date.now();
    const t = setInterval(() => setNow(serverTime + (Date.now() - base)), 250);
    return () => clearInterval(t);
  }, [expiresAt, serverTime]);
  const left = expiresAt ? Math.max(0, Math.ceil((expiresAt - now) / 1000)) : null;
  return (
    <div className="mt-6 w-full rounded-[32px] border-[5px] border-[#1c1530] bg-pink px-6 py-4 text-center shadow-[0_8px_0_#1c1530]">
      <p className="text-[26px] font-black">
        <E>📍 </E>現場報到碼
      </p>
      <div className="mt-2 flex justify-center gap-3">
        {code.split("").map((d, i) => (
          <span
            key={`${code}-${i}`}
            className="grid h-[110px] w-[84px] place-items-center rounded-[22px] border-[4px] border-[#1c1530] bg-white font-display text-[80px] font-bold leading-none text-ink animate-pop"
          >
            {d}
          </span>
        ))}
      </div>
      {left !== null && (
        <div className="mx-auto mt-3 h-4 max-w-[360px] overflow-hidden rounded-full border-[3px] border-[#1c1530] bg-white/40">
          <div className="h-full bg-yellow transition-[width] duration-200 ease-linear" style={{ width: `${(left / 60) * 100}%` }} />
        </div>
      )}
    </div>
  );
}

function CheckinWall({ snap, fresh, joinUrl, qr }: { snap: ScreenSnapshot; fresh: Set<string>; joinUrl: string; qr: string }) {
  const pro = useIsPro();
  const ticker = pro ? [] : snap.wall.slice(0, 14);
  return (
    <>
      <section className="absolute left-16 top-[150px] flex w-[520px] flex-col items-center">
        {snap.onsite ? (
          <>
            <div className="flex w-full gap-4">
              <div className="flex-1 rounded-[32px] border-[5px] border-[#1c1530] bg-yellow px-5 py-4 text-center text-ink shadow-[0_8px_0_#1c1530]">
                <p className="text-[24px] font-black">現場報到</p>
                <p className="font-display text-[96px] font-bold leading-none tracking-tight">
                  <CountUp value={snap.onsite.verified} />
                </p>
              </div>
              <div className="flex-1 rounded-[32px] border-[5px] border-[#1c1530] bg-white px-5 py-4 text-center text-ink shadow-[0_8px_0_#1c1530]">
                <p className="text-[24px] font-black">已簽到</p>
                <p className="font-display text-[96px] font-bold leading-none tracking-tight">
                  <CountUp value={snap.count} />
                </p>
              </div>
            </div>
            <OnsiteCodeCard code={snap.onsite.code} expiresAt={snap.onsite.expiresAt} serverTime={snap.onsite.serverTime} />
            <div className="mt-7">
              <JoinPanel joinUrl={joinUrl} qr={qr} size={230} label="掃碼輸入報到碼" />
            </div>
          </>
        ) : (
          <>
            <div className="w-full rounded-[36px] border-[5px] border-[#1c1530] bg-yellow px-8 py-6 text-center text-ink shadow-[0_10px_0_#1c1530]">
              <p className="text-[28px] font-black">已簽到人數</p>
              <p className="font-display text-[150px] font-bold leading-none tracking-tight">
                <CountUp value={snap.count} />
              </p>
            </div>
            <div className="mt-10">
              <JoinPanel joinUrl={joinUrl} qr={qr} size={300} />
            </div>
          </>
        )}
      </section>

      {pro ? <NameWall wall={snap.wall} fresh={fresh} /> : <section className="absolute left-[640px] right-16 top-[150px] h-[770px] overflow-hidden rounded-[40px] border-[5px] border-white/15 bg-white/[0.06] p-8">
        <h2 className="mb-6 text-[32px] font-black">
          🎉 歡迎大家！<span className="ml-3 text-2xl font-bold text-white/60">頭像牆即時更新中</span>
        </h2>
        {snap.wall.length === 0 ? (
          <div className="grid h-[560px] place-items-center text-center">
            <div>
              <p className="animate-wiggle text-[120px]">👋</p>
              <p className="mt-4 text-4xl font-black">搶當第一位簽到的人！</p>
            </div>
          </div>
        ) : (
          <ul className="grid grid-cols-10 gap-x-4 gap-y-5">
            {snap.wall.map((p) => (
              <li key={p.id} className={cx("flex flex-col items-center", fresh.has(p.id) && "animate-pop")}>
                <span
                  className={cx(
                    "grid h-[86px] w-[86px] place-items-center rounded-full border-[4px] text-[46px]",
                    fresh.has(p.id) ? "border-yellow shadow-[0_0_0_6px_rgb(255_201_60_/_0.35)]" : "border-[#1c1530]",
                  )}
                  style={{ background: avatarBg(p.avatar) }}
                >
                  {p.avatar}
                </span>
                <span className="mt-2 max-w-[110px] truncate text-lg font-bold">{p.name}</span>
              </li>
            ))}
          </ul>
        )}
      </section>}

      <footer className="deco absolute inset-x-0 bottom-0 h-[110px] overflow-hidden border-t-[5px] border-[#1c1530] bg-pink">
        {ticker.length > 0 && (
          <div className="flex h-full w-max items-center whitespace-nowrap" style={{ animation: `marquee ${Math.max(20, ticker.length * 4)}s linear infinite` }}>
            {[0, 1].map((k) => (
              <div key={k} className="flex items-center" aria-hidden={k === 1}>
                {ticker.map((p) => (
                  <span key={p.id} className="mx-10 text-[30px] font-black">
                    {p.avatar} 歡迎 {p.name} 加入！
                  </span>
                ))}
              </div>
            ))}
          </div>
        )}
      </footer>
    </>
  );
}

/** 研討會簽到名單：名牌格，後排也看得清楚；最新簽到排最前面 */
function NameWall({ wall, fresh }: { wall: WallParticipant[]; fresh: Set<string> }) {
  const shown = wall.slice(0, 32);
  return (
    <section className="absolute left-[660px] right-16 top-[150px] bottom-16 flex flex-col">
      <h2 className="flex items-baseline gap-5 text-[40px] font-bold">
        歡迎蒞臨 <span className="text-2xl font-medium text-white/70">最新簽到</span>
      </h2>
      {shown.length === 0 ? (
        <p className="m-auto text-[40px] font-semibold text-white/75">請掃描左側 QR Code 完成簽到</p>
      ) : (
        <ul className="mt-7 grid flex-1 auto-rows-[86px] grid-cols-4 content-start gap-3.5">
          {shown.map((p) => (
            <li
              key={p.id}
              className={cx(
                "flex items-center justify-center rounded-[10px] px-4 text-[32px] font-semibold transition-colors duration-1000",
                fresh.has(p.id) ? "animate-pop bg-yellow text-ink" : "bg-white/10",
              )}
            >
              <span className="truncate">{p.name}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const coverDate = new Intl.DateTimeFormat("zh-TW", { year: "numeric", month: "long", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Taipei" });

/** 研討會待機畫面：與手機封面相同的滿版主色，標題、時間、地點與報到 QR */
function CoverScene({ snap, joinUrl, qr }: { snap: ScreenSnapshot; joinUrl: string; qr: string }) {
  const { event } = snap;
  return (
    <section className="absolute inset-0 grid grid-cols-[1300px_1fr]">
      <div className="flex flex-col bg-(--accent) px-20 py-20">
        <div className="h-20">
          {event.logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={event.logoUrl} alt="" className="h-20 w-auto rounded-lg bg-white p-2" />
          )}
        </div>
        <div className="my-auto">
          <h1 className="text-[104px] font-bold leading-[1.2] [text-wrap:balance]">{event.name}</h1>
          {event.tagline && <p className="mt-6 text-[40px] font-medium text-white/85">{event.tagline}</p>}
        </div>
        <ul className="space-y-4 border-t border-white/30 pt-9 text-[34px] font-medium">
          {event.startsAt && (
            <li className="flex items-center gap-5">
              <Icon name="calendar" size={38} />
              {coverDate.format(event.startsAt)}
            </li>
          )}
          {event.venue && (
            <li className="flex items-center gap-5">
              <Icon name="pin" size={38} />
              {event.venue}
            </li>
          )}
        </ul>
      </div>
      <div className="flex flex-col items-center justify-center">
        <JoinPanel joinUrl={joinUrl} qr={qr} label={snap.onsite ? "掃碼報到" : "掃碼簽到"} />
        <p className="mt-12 text-[28px] font-medium text-white/80">已有 {snap.count.toLocaleString("zh-TW")} 人完成簽到</p>
      </div>
    </section>
  );
}

function IdleScene({ snap, joinUrl, qr }: { snap: ScreenSnapshot; joinUrl: string; qr: string }) {
  const pro = useIsPro();
  if (pro) return <CoverScene snap={snap} joinUrl={joinUrl} qr={qr} />;
  return (
    <section className="absolute inset-x-16 bottom-16 top-[150px] flex items-center justify-between gap-16">
      <div className="max-w-[1100px]">
        <p className="inline-block rotate-[-2deg] rounded-full border-[4px] border-[#1c1530] bg-yellow px-6 py-2 text-[30px] font-black text-ink">
          活動即將開始<E> ✨</E>
        </p>
        <h1 className="mt-8 text-[96px] font-black leading-[1.1] [text-wrap:balance] [text-shadow:0_8px_0_#1c1530]">{snap.event.name}</h1>
        {snap.event.tagline && <p className="mt-6 text-[40px] font-bold text-white/80">{snap.event.tagline}</p>}
        <p className="mt-10 text-[32px] font-bold">
          已有 <span className="font-display text-yellow">{snap.count}</span> 人完成簽到
        </p>
      </div>
      <JoinPanel joinUrl={joinUrl} qr={qr} />
    </section>
  );
}

const BAR = ["#ff5a7a", "#ffc93c", "#1fbf9a", "#4d8dff", "#8b5cf6", "#ff8f5a"];
const MEDAL = ["🥇", "🥈", "🥉"];

function BoothRanking({ stats, bumped }: { stats: NonNullable<ScreenSnapshot["booths"]>; bumped: string | null }) {
  const pro = useIsPro();
  const top = stats.booths.slice(0, 8);
  const max = Math.max(1, ...top.map((b) => b.visits));
  return (
    <>
      <section className="absolute left-16 top-[150px] flex w-[460px] flex-col gap-8">
        <div className="rounded-[36px] border-[5px] border-[#1c1530] bg-yellow px-8 py-6 text-center text-ink shadow-[0_10px_0_#1c1530]">
          <p className="text-[28px] font-black">總參觀人次</p>
          <p className="font-display text-[130px] font-bold leading-none tracking-tight">
            <CountUp value={stats.totalStamps} />
          </p>
        </div>
        <div className="grid grid-cols-2 gap-6">
          <div className="rounded-[30px] border-[5px] border-[#1c1530] bg-mint px-5 py-5 text-center shadow-[0_8px_0_#1c1530]">
            <p className="text-[22px] font-black">集滿 {stats.goal} 章</p>
            <p className="font-display text-[64px] font-bold leading-none">{stats.completed}</p>
          </div>
          <div className="rounded-[30px] border-[5px] border-[#1c1530] bg-sky px-5 py-5 text-center shadow-[0_8px_0_#1c1530]">
            <p className="text-[22px] font-black">集章人數</p>
            <p className="font-display text-[64px] font-bold leading-none">{stats.visitors}</p>
          </div>
        </div>
        <p className="text-center text-[26px] font-bold text-white/70"><E>📱 </E>到攤位掃 QR Code 集章</p>
      </section>

      <section className="absolute left-[580px] right-16 top-[150px] bottom-16 rounded-[40px] border-[5px] border-white/15 bg-white/[0.06] p-10">
        <h2 className="mb-8 text-[44px] font-black">
          <E>🎪 </E>攤位人氣榜 <span className="ml-3 text-2xl font-bold text-white/60">即時更新</span>
        </h2>
        {top.length === 0 ? (
          <p className="mt-32 text-center text-4xl font-black text-white/70">攤位準備中<E> ✨</E></p>
        ) : (
          <ol className="space-y-5">
            {top.map((b, i) => (
              <li key={b.id} className="grid grid-cols-[80px_380px_1fr] items-center gap-5" style={{ transition: "transform .5s" }}>
                <span className="text-center text-[48px] font-black leading-none">
                  {MEDAL[i] ? <><span className="emo">{MEDAL[i]}</span><span className="ico">{i + 1}</span></> : <span className="font-display text-[40px] text-white/70">{i + 1}</span>}
                </span>
                <span className="truncate text-[36px] font-black">
                  <E>{b.emoji} </E>
                  {b.name}
                </span>
                <span className="relative h-[62px] rounded-full border-[4px] border-[#1c1530] bg-white/10">
                  <span
                    className={cx("absolute inset-y-0 left-0 rounded-full transition-[width] duration-700", bumped === b.id && "animate-pulse")}
                    style={{ width: `${Math.max(6, (b.visits / max) * 100)}%`, background: pro ? (i === 0 ? "var(--color-yellow)" : "#7f93a8") : BAR[i % BAR.length] }}
                  />
                  <span className="absolute inset-y-0 right-2 flex items-center gap-3">
                    {bumped === b.id && <span className="animate-pop font-display text-[30px] font-bold text-yellow [text-shadow:0_3px_0_#1c1530]">+1</span>}
                    <span className="rounded-full border-[3px] border-[#1c1530] bg-white px-4 font-display text-[30px] font-bold leading-[44px] text-ink">
                      {b.visits}
                      <span className="ml-1 text-lg">人</span>
                    </span>
                  </span>
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}

function Loading() {
  return (
    <section className="absolute inset-0 grid place-items-center">
      <p className="animate-wiggle text-[120px]"><E>🎁</E></p>
      <p className="ico text-4xl font-semibold text-white/70">載入中…</p>
    </section>
  );
}

function ComingSoon({ label }: { label: string }) {
  return (
    <section className="absolute inset-0 grid place-items-center">
      <div className="text-center">
        <p className="emo text-[120px]">🚧</p>
        <p className="mt-4 text-5xl font-black">「{label}」畫面開發中</p>
      </div>
    </section>
  );
}

function JoinToast({ p }: { p: WallParticipant }) {
  // 專業風格的名單已會標示最新簽到，不再跳出提示
  if (useIsPro()) return null;
  return (
    <div className="absolute bottom-[150px] left-[700px] flex animate-rise items-center gap-5 rounded-full border-[5px] border-[#1c1530] bg-white py-3 pl-3 pr-10 text-ink shadow-[0_8px_0_#1c1530]">
      <span className="grid h-20 w-20 place-items-center rounded-full border-[4px] border-[#1c1530] text-5xl" style={{ background: avatarBg(p.avatar) }}>
        {p.avatar}
      </span>
      <span className="text-[34px] font-black">
        {p.name} <span className="text-pink">加入了！</span>
      </span>
    </div>
  );
}

function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / 700);
      const eased = 1 - Math.pow(1 - k, 3);
      const v = Math.round(a + (value - a) * eased);
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
      else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{shown.toLocaleString("zh-TW")}</>;
}
