"use client";

import { useEffect, useRef, useState } from "react";
import type { Scene } from "@/db/schema";
import { api } from "@/lib/client-fetch";
import { cx } from "@/components/ui";

const LABEL: Record<Scene["type"], { emoji: string; text: string; tone: string }> = {
  idle: { emoji: "☕", text: "活動即將開始，請稍候", tone: "bg-white" },
  checkin: { emoji: "📸", text: "簽到進行中，大螢幕正在播放頭像牆", tone: "bg-pink-soft" },
  poll: { emoji: "🗳️", text: "投票開放中！快來投下你的一票", tone: "bg-sky-soft" },
  quiz: { emoji: "🧠", text: "問答開始！準備搶答", tone: "bg-grape-soft" },
  leaderboard: { emoji: "🏆", text: "排行榜揭曉中", tone: "bg-yellow-soft" },
  stamps: { emoji: "🎟️", text: "集章進度統計中", tone: "bg-mint-soft" },
  draw: { emoji: "🎁", text: "抽獎進行中，祝你好運！", tone: "bg-yellow-soft" },
};

/**
 * 手機端即時狀態：每 3 秒輕量輪詢一次（版本號未變只回極小 JSON），
 * 頁面切到背景時暫停，回到前景立即更新。
 */
export default function LiveBanner({
  code,
  initialScene,
  initialVersion,
}: {
  code: string;
  initialScene: Scene;
  initialVersion: number;
}) {
  const [scene, setScene] = useState(initialScene);
  const [offline, setOffline] = useState(false);
  const [flash, setFlash] = useState(false);
  const version = useRef(initialVersion);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const tick = async () => {
      if (document.visibilityState === "visible") {
        const r = await api<{ changed: boolean; version: number; scene?: Scene }>(
          `/api/e/${code}/state?v=${version.current}`,
          { code, retries: 0 },
        );
        if (r.ok) {
          setOffline(false);
          if (r.data.changed && r.data.scene) {
            version.current = r.data.version;
            setScene((prev) => {
              if (prev.type !== r.data.scene!.type) {
                setFlash(true);
                navigator.vibrate?.(80);
                setTimeout(() => setFlash(false), 1200);
              }
              return r.data.scene!;
            });
          }
        } else if (r.error.code === "network") setOffline(true);
      }
      if (!stopped) timer = setTimeout(tick, 3000);
    };
    timer = setTimeout(tick, 3000);
    const onVis = () => {
      if (document.visibilityState === "visible") {
        clearTimeout(timer);
        tick();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [code]);

  const l = LABEL[scene.type];
  return (
    <div aria-live="polite" className="space-y-2">
      {offline && (
        <p className="rounded-2xl border-2 border-ink bg-white px-4 py-2 text-sm font-bold">📡 連線不穩，正在重新連線…</p>
      )}
      <div className={cx("sticker flex items-center gap-3 p-4", l.tone, flash && "animate-pop")}>
        <span className="relative flex h-3 w-3 shrink-0">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-pink opacity-75" />
          <span className="relative inline-flex h-3 w-3 rounded-full bg-pink" />
        </span>
        <span className="text-2xl" aria-hidden>
          {l.emoji}
        </span>
        <p className="font-bold leading-snug">
          <span className="mr-1 text-xs font-black tracking-wider text-pink">LIVE</span>
          {l.text}
        </p>
      </div>
    </div>
  );
}
