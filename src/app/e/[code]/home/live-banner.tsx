"use client";

import { useIsPro } from "@/components/tone";
import { E, type IconName } from "@/components/icons";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Scene } from "@/db/schema";
import { api } from "@/lib/client-fetch";
import { POLL_MS, isHotScene, jitter } from "@/lib/poll-interval";
import { cx } from "@/components/ui";

const LABEL: Record<Scene["type"], { emoji: string; text: string; tone: string }> = {
  idle: { emoji: "☕", text: "活動即將開始，請稍候", tone: "bg-white" },
  checkin: { emoji: "📸", text: "簽到進行中，大螢幕正在播放頭像牆", tone: "bg-pink-soft" },
  poll: { emoji: "🗳️", text: "投票開放中！快來投下你的一票", tone: "bg-sky-soft" },
  quiz: { emoji: "🧠", text: "問答開始！準備搶答", tone: "bg-grape-soft" },
  leaderboard: { emoji: "🏆", text: "排行榜揭曉中", tone: "bg-yellow-soft" },
  stamps: { emoji: "🎪", text: "大螢幕正在公布攤位人氣榜！", tone: "bg-mint-soft" },
  draw: { emoji: "🎁", text: "抽獎進行中，抬頭看大螢幕，祝你好運！", tone: "bg-yellow-soft" },
};

/** 研討會用語 */
const PRO_LABEL: Record<Scene["type"], { icon: IconName; text: string }> = {
  idle: { icon: "clock", text: "活動即將開始，請稍候" },
  checkin: { icon: "check", text: "簽到進行中" },
  poll: { icon: "vote", text: "投票已開放" },
  quiz: { icon: "quiz", text: "問答進行中" },
  leaderboard: { icon: "trophy", text: "問答排名已公布" },
  stamps: { icon: "stamp", text: "大螢幕正在公布展攤人氣" },
  draw: { icon: "gift", text: "抽獎進行中，請看大螢幕" },
};

/**
 * 手機端即時狀態：輕量輪詢版本號（未變只回極小 JSON）。投票、問答、抽獎進行中每 3 秒一次，
 * 待機時每 10 秒一次；頁面切到背景時暫停，回到前景立即更新。
 */
export default function LiveBanner({
  code,
  initialScene,
  initialVersion,
  initialWins = 0,
}: {
  code: string;
  initialScene: Scene;
  initialVersion: number;
  initialWins?: number;
}) {
  const [wins, setWins] = useState(initialWins);
  const [newWin, setNewWin] = useState(false);
  const [scene, setScene] = useState(initialScene);
  const [offline, setOffline] = useState(false);
  const [flash, setFlash] = useState(false);
  const version = useRef(initialVersion);
  const sceneRef = useRef(initialScene);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    // 同一時間只跑一個輪詢迴圈：回到前景時若上一次請求還在進行，就等它結束後照常排程
    let running = false;
    const tick = async () => {
      running = true;
      if (document.visibilityState === "visible") {
        const r = await api<{ changed: boolean; version: number; scene?: Scene; wins?: number }>(
          `/api/e/${code}/state?v=${version.current}`,
          { code, retries: 0 },
        );
        if (r.ok) {
          setOffline(false);
          if (r.data.changed && r.data.scene) {
            version.current = r.data.version;
            const w = r.data.wins;
            if (typeof w === "number") {
              setWins((prev) => {
                if (w > prev) {
                  setNewWin(true);
                  if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.([120, 60, 120, 60, 240]);
                }
                return w;
              });
            }
            sceneRef.current = r.data.scene;
            setScene((prev) => {
              if (prev.type !== r.data.scene!.type) {
                setFlash(true);
                if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(80);
                setTimeout(() => setFlash(false), 1200);
              }
              return r.data.scene!;
            });
          }
        } else if (r.error.code === "network") setOffline(true);
      }
      running = false;
      if (!stopped) timer = setTimeout(tick, next());
    };
    const next = () => jitter(isHotScene(sceneRef.current) ? POLL_MS.home.hot : POLL_MS.home.idle);
    timer = setTimeout(tick, next());
    const onVis = () => {
      if (document.visibilityState === "visible" && !running) {
        clearTimeout(timer);
        void tick();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [code]);

  const pro = useIsPro();
  const l = LABEL[scene.type];
  const pl = PRO_LABEL[scene.type];
  return (
    <div aria-live="polite" className="space-y-2">
      {wins > 0 && (
        <Link
          href={`/e/${code}/prizes`}
          className={cx("sticker focus-ring flex items-center gap-3 bg-yellow p-4", newWin && "animate-pop")}
        >
          <span className="text-4xl" aria-hidden>
            <E i="gift">🎉</E>
          </span>
          <span className="flex-1">
            <span className="block text-lg font-black">{newWin ? "恭喜！你中獎了！" : `你已中獎 ${wins} 項`}</span>
            <span className="text-sm font-bold">點這裡查看獎項與領獎 QR →</span>
          </span>
        </Link>
      )}
      {offline && (
        <p className="rounded-2xl border-2 border-ink bg-white px-4 py-2 text-sm font-bold"><E i="wifi">📡</E> 連線不穩，正在重新連線…</p>
      )}
      <BannerShell
        href={
          scene.type === "poll" ? `/e/${code}/poll?id=${scene.pollId}` : scene.type === "quiz" || scene.type === "leaderboard" ? `/e/${code}/quiz` : null
        }
        className={cx("sticker flex items-center gap-3 p-4", l.tone, flash && "animate-pop")}
      >
        <span className="deco relative flex h-3 w-3 shrink-0">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-pink opacity-75" />
          <span className="relative inline-flex h-3 w-3 rounded-full bg-pink" />
        </span>
        <span className="text-2xl" aria-hidden>
          <E i={pl.icon}>{l.emoji}</E>
        </span>
        <p className="font-bold leading-snug">
          {!pro && <span className="mr-1 text-xs font-black tracking-wider text-pink">LIVE</span>}
          {pro ? pl.text : l.text}
        </p>
        {(scene.type === "poll" || scene.type === "quiz" || scene.type === "leaderboard") && (
          <span className="ml-auto shrink-0 rounded-full border-2 border-ink bg-pink px-3 py-1 text-sm font-black text-white">
            {scene.type === "poll" ? "去投票" : scene.type === "quiz" ? "去作答" : "看排名"} →
          </span>
        )}
      </BannerShell>
    </div>
  );
}

function BannerShell({ href, className, children }: { href: string | null; className: string; children: React.ReactNode }) {
  return href ? (
    <Link href={href} className={cx("focus-ring", className)}>
      {children}
    </Link>
  ) : (
    <div className={className}>{children}</div>
  );
}
