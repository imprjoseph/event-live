import type { CSSProperties } from "react";
import { E } from "./icons";
import { cx } from "./ui";

const INKS = ["#ff5a7a", "#8b5cf6", "#1fbf9a", "#4d8dff", "#ff8f5a"];

/** 印章圖樣：圓形虛線框 + 攤位圖示，模擬實體印章 */
export function StampSeal({
  emoji,
  label,
  size = 96,
  seed = 0,
  animate,
  className,
}: {
  emoji: string;
  label?: string;
  size?: number;
  seed?: number;
  animate?: boolean;
  className?: string;
}) {
  const ink = INKS[Math.abs(seed) % INKS.length];
  return (
    <span
      className={cx("seal relative inline-grid shrink-0 place-items-center rounded-full", animate ? "animate-stamp" : "-rotate-10", className)}
      style={{
        "--seal": ink,
        width: size,
        height: size,
        border: `${Math.max(3, size / 22)}px solid var(--seal)`,
        boxShadow: `inset 0 0 0 ${Math.max(2, size / 34)}px #fff, inset 0 0 0 ${Math.max(4, size / 18)}px var(--seal)`,
        background: "color-mix(in srgb, var(--seal) 12%, white)",
      } as CSSProperties}
      aria-hidden
    >
      <span style={{ fontSize: size * 0.42, lineHeight: 1 }}>
        <E i="check">{emoji}</E>
      </span>
      {label && (
        <span
          className="absolute bottom-[14%] max-w-[78%] truncate rounded-full px-1.5 font-black text-white"
          style={{ background: "var(--seal)", fontSize: Math.max(9, size * 0.11) }}
        >
          {label}
        </span>
      )}
    </span>
  );
}

/** 依字串產生穩定的數字（讓每個攤位的印章顏色固定） */
export function seedOf(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}
