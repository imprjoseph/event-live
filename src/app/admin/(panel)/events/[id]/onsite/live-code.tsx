"use client";

import { useEffect, useRef, useState } from "react";
import { cx } from "@/components/ui";

type Data = {
  code: string;
  expiresAt: number | null;
  rotating: boolean;
  serverTime: number;
  stats: { registered: number; verified: number; self: number; staff: number; absent: number };
};

/**
 * 即時報到碼：每 5 秒向伺服器取一次（動態碼在換碼瞬間也會立刻重抓）。
 * 碼由伺服器計算，前端不持有密鑰；以 serverTime 校正倒數，避免平板時鐘不準。
 */
export function useOnsiteCode(eventId: string) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const skew = useRef(0);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      let wait = 5000;
      try {
        const r = await fetch(`/api/admin/events/${eventId}/onsite-code`, { cache: "no-store" });
        const j = await r.json();
        if (stop) return;
        if (j.ok) {
          skew.current = j.data.serverTime - Date.now();
          setData(j.data);
          setError(null);
          if (j.data.expiresAt) wait = Math.min(wait, Math.max(300, j.data.expiresAt - j.data.serverTime + 150));
        } else setError(j.error?.message ?? "讀取失敗");
      } catch {
        if (!stop) setError("連線中斷，重新連線中…");
      }
      if (!stop) timer = setTimeout(load, wait);
    };
    load();
    const tick = setInterval(() => setNow(Date.now() + skew.current), 250);
    return () => {
      stop = true;
      clearTimeout(timer);
      clearInterval(tick);
    };
  }, [eventId]);

  const left = data?.expiresAt ? Math.max(0, Math.ceil((data.expiresAt - now) / 1000)) : null;
  return { data, error, left };
}

export function LiveCode({ eventId, size = "md" }: { eventId: string; size?: "md" | "xl" }) {
  const { data, error, left } = useOnsiteCode(eventId);
  const xl = size === "xl";
  return (
    <div className="flex flex-col items-center gap-3" aria-live="polite">
      <div className={cx("flex", xl ? "gap-6" : "gap-2")}>
        {(data?.code ?? "····").split("").map((d, i) => (
          <span
            key={`${data?.code}-${i}`}
            className={cx(
              "grid place-items-center border-ink bg-yellow font-display font-bold leading-none text-ink animate-pop",
              xl
                ? "h-[34vh] w-[22vh] rounded-[4vh] border-[1vh] text-[26vh] shadow-[0_1.4vh_0_#1c1530]"
                : "h-20 w-14 rounded-2xl border-[3px] text-5xl shadow-[0_4px_0_#2b2140]",
            )}
          >
            {d}
          </span>
        ))}
      </div>
      {left !== null && (
        <div className={cx("w-full", xl ? "max-w-[96vh]" : "max-w-[260px]")}>
          <div className={cx("overflow-hidden rounded-full border-ink bg-white", xl ? "h-[2.4vh] border-[0.5vh]" : "h-3 border-2")}>
            <div className="h-full bg-pink transition-[width] duration-200 ease-linear" style={{ width: `${(left / 60) * 100}%` }} />
          </div>
          <p className={cx("mt-1 text-center font-bold", xl ? "text-[3.4vh] text-white/80" : "text-sm text-ink-soft")}>
            {left} 秒後更換
          </p>
        </div>
      )}
      {error && <p className={cx("font-bold text-pink", xl && "text-[3vh]")}>{error}</p>}
    </div>
  );
}

export function LiveCount({ eventId }: { eventId: string }) {
  const { data } = useOnsiteCode(eventId);
  if (!data) return null;
  return (
    <span className="font-display">
      {data.stats.verified} / {data.stats.registered}
    </span>
  );
}
