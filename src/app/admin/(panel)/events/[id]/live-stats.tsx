"use client";

import { useEffect, useState } from "react";
import type { RealtimeMessage, WallParticipant } from "@/lib/realtime-types";
import { avatarBg } from "@/lib/avatars";
import { Avatar } from "@/components/ui";

/** 後台即時數據：沿用大螢幕 SSE 串流，在線人數每 15 秒重抓一次 */
export default function LiveStats({
  code,
  token,
  initialCount,
  initialOnline,
  initialRecent,
}: {
  code: string;
  token: string;
  initialCount: number;
  initialOnline: number;
  initialRecent: WallParticipant[];
}) {
  const [count, setCount] = useState(initialCount);
  const [online, setOnline] = useState(initialOnline);
  const [recent, setRecent] = useState(initialRecent);

  useEffect(() => {
    const q = `t=${encodeURIComponent(token)}`;
    const es = new EventSource(`/api/screen/${code}/stream?${q}`);
    es.onmessage = (ev) => {
      const msg = JSON.parse(ev.data) as RealtimeMessage;
      if (msg.type === "checkin.created") {
        setCount((c) => Math.max(c, msg.payload.count));
        setRecent((r) => [msg.payload.participant, ...r.filter((x) => x.id !== msg.payload.participant.id)].slice(0, 12));
      }
    };
    const t = setInterval(async () => {
      try {
        const r = await fetch(`/api/screen/${code}/snapshot?${q}`, { cache: "no-store" });
        const j = await r.json();
        if (j.ok) {
          setOnline(j.data.online);
          setCount(j.data.count);
        }
      } catch {}
    }, 15_000);
    return () => {
      es.close();
      clearInterval(t);
    };
  }, [code, token]);

  const stats = [
    { label: "已簽到", value: count, emoji: "👥", bg: "bg-pink-soft" },
    { label: "即時在線", value: online, emoji: "🟢", bg: "bg-mint-soft" },
  ];

  return (
    <div className="grid gap-4 md:grid-cols-[repeat(2,minmax(0,200px))_1fr]">
      {stats.map((s) => (
        <div key={s.label} className={`sticker p-5 ${s.bg}`}>
          <p className="font-bold">
            {s.emoji} {s.label}
          </p>
          <p className="mt-1 font-display text-5xl font-semibold" aria-live="polite">
            {s.value}
          </p>
        </div>
      ))}
      <div className="sticker p-5">
        <p className="font-bold">✨ 最新簽到</p>
        {recent.length === 0 ? (
          <p className="mt-3 text-ink-soft">還沒有人簽到</p>
        ) : (
          <ul className="mt-3 flex flex-wrap gap-2">
            {recent.map((p) => (
              <li key={p.id} className="flex items-center gap-1.5 rounded-full border-2 border-ink bg-white py-0.5 pl-0.5 pr-3 text-sm font-bold animate-pop">
                <Avatar emoji={p.avatar} bg={avatarBg(p.avatar)} size={28} ring={false} />
                {p.name}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
