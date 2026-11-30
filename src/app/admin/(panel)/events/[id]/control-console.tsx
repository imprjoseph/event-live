"use client";

import { useState, useTransition } from "react";
import type { Scene } from "@/db/schema";
import { Alert, cx } from "@/components/ui";
import { setSceneAction } from "../../../actions";

const SCENES: { scene: Scene; emoji: string; title: string; desc: string; ready: boolean }[] = [
  { scene: { type: "idle" }, emoji: "☕", title: "待機畫面", desc: "活動名稱 + 簽到 QR", ready: true },
  { scene: { type: "checkin" }, emoji: "📸", title: "簽到頭像牆", desc: "即時人數與頭像", ready: true },
  { scene: { type: "leaderboard" }, emoji: "🏆", title: "排行榜", desc: "問答積分排名", ready: false },
  { scene: { type: "stamps" }, emoji: "🎟️", title: "集章統計", desc: "攤位人氣排行", ready: false },
];

export default function ControlConsole({ eventId, scene }: { eventId: string; scene: Scene }) {
  const [current, setCurrent] = useState(scene.type);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="mt-5 space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {SCENES.map((s) => {
          const active = current === s.scene.type;
          return (
            <button
              key={s.scene.type}
              type="button"
              disabled={!s.ready || pending}
              aria-pressed={active}
              onClick={() =>
                start(async () => {
                  setError(null);
                  const prev = current;
                  setCurrent(s.scene.type); // 樂觀更新
                  const r = await setSceneAction(eventId, s.scene);
                  if (r?.error) {
                    setCurrent(prev);
                    setError(r.error);
                  }
                })
              }
              className={cx(
                "focus-ring relative flex items-center gap-4 rounded-3xl border-[2.5px] border-ink p-4 text-left transition-transform disabled:cursor-not-allowed",
                active ? "-translate-y-0.5 bg-pink text-white shadow-[0_5px_0_#2b2140]" : "bg-white hover:-translate-y-0.5",
                !s.ready && "opacity-50",
              )}
            >
              <span className="text-4xl" aria-hidden>
                {s.emoji}
              </span>
              <span>
                <span className="block text-lg font-black">{s.title}</span>
                <span className={cx("text-sm font-semibold", active ? "text-white/85" : "text-ink-soft")}>
                  {s.ready ? s.desc : "下一階段開放"}
                </span>
              </span>
              {active && (
                <span className="absolute right-4 top-4 rounded-full border-2 border-ink bg-yellow px-2 text-xs font-black text-ink">
                  ON AIR
                </span>
              )}
            </button>
          );
        })}
      </div>
      {error && <Alert>{error}</Alert>}
    </div>
  );
}
