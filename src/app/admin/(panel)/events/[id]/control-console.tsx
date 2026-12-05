"use client";

import { useState, useTransition } from "react";
import type { Scene } from "@/db/schema";
import { Alert, cx } from "@/components/ui";
import { setSceneAction } from "../../../actions";

const SCENES: { scene: Scene; emoji: string; title: string; desc: string; ready: boolean }[] = [
  { scene: { type: "idle" }, emoji: "☕", title: "待機畫面", desc: "活動名稱 + 簽到 QR", ready: true },
  { scene: { type: "checkin" }, emoji: "📸", title: "簽到頭像牆", desc: "即時人數與頭像", ready: true },
  { scene: { type: "leaderboard" }, emoji: "🏆", title: "排行榜", desc: "問答積分排名", ready: true },
  { scene: { type: "stamps" }, emoji: "🎪", title: "攤位人氣榜", desc: "各攤參觀人數排行", ready: true },
];

export default function ControlConsole({
  eventId,
  scene,
  boothsEnabled,
  quizEnabled,
}: {
  eventId: string;
  scene: Scene;
  boothsEnabled: boolean;
  quizEnabled: boolean;
}) {
  const scenes = SCENES.filter((s) => (s.scene.type !== "stamps" || boothsEnabled) && (s.scene.type !== "leaderboard" || quizEnabled));
  const [current, setCurrent] = useState(scene.type);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="mt-5 space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {scenes.map((s) => {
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
      {current === "poll" && (
        <p className="rounded-2xl bg-sky-soft px-4 py-3 text-sm font-bold">🗳️ 大螢幕正在顯示投票畫面，請到「即時投票」頁操作；點上方任一畫面即可切回。</p>
      )}
      {current === "quiz" && (
        <p className="rounded-2xl bg-grape-soft px-4 py-3 text-sm font-bold">🧠 大螢幕正在顯示問答題目，請到「搶答問答」頁操作；點上方任一畫面即可切回。</p>
      )}
      {current === "draw" && (
        <p className="rounded-2xl bg-yellow-soft px-4 py-3 text-sm font-bold">🎁 大螢幕正在顯示抽獎畫面，請到「抽獎」頁操作；點上方任一畫面即可切回。</p>
      )}
      {error && <Alert>{error}</Alert>}
    </div>
  );
}
