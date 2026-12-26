import type { ComponentProps, ReactNode } from "react";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

/* ----------------------------- 品牌 ----------------------------- */

export function LogoMark({ size = 40, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden className={className}>
      <path
        d="M24 4C12.4 4 4 11.6 4 21.5c0 6 3.2 11 8.2 14.1L10.5 44l9.2-5.3c1.4.2 2.8.3 4.3.3 11.6 0 20-7.6 20-17.5S35.6 4 24 4Z"
        className="logo-bubble"
        fill="#ff5a7a"
        stroke="#2b2140"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path
        d="m24 11.5 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L24 26.3l-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9L24 11.5Z"
        className="logo-star"
        fill="#ffc93c"
        stroke="#2b2140"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Brand({ className }: { className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-2", className)}>
      <LogoMark size={34} />
      <span className="font-display text-xl font-semibold tracking-tight">
        Hi<span className="brand-live text-pink">Live</span>
      </span>
    </span>
  );
}

/* ----------------------------- 按鈕 ----------------------------- */

type Tone = "pink" | "yellow" | "mint" | "sky" | "grape" | "white" | "ink";
const TONE: Record<Tone, string> = {
  pink: "bg-pink text-white",
  yellow: "bg-yellow text-ink",
  mint: "bg-mint text-white",
  sky: "bg-sky text-white",
  grape: "bg-grape text-white",
  white: "bg-white text-ink",
  ink: "bg-ink text-white",
};

export function Button({
  tone = "pink",
  block,
  size = "md",
  className,
  ...props
}: ComponentProps<"button"> & { tone?: Tone; block?: boolean; size?: "sm" | "md" | "lg" }) {
  return (
    <button
      className={cx(
        "btn",
        TONE[tone],
        block && "w-full",
        size === "sm" && "!min-h-10 !px-4 !text-sm",
        size === "lg" && "!min-h-16 !text-xl",
        className,
      )}
      {...props}
    />
  );
}

export function LinkButton({
  tone = "pink",
  block,
  size = "md",
  className,
  ...props
}: ComponentProps<"a"> & { tone?: Tone; block?: boolean; size?: "sm" | "md" | "lg" }) {
  return (
    <a
      className={cx(
        "btn",
        TONE[tone],
        block && "w-full",
        size === "sm" && "!min-h-10 !px-4 !text-sm",
        size === "lg" && "!min-h-16 !text-xl",
        className,
      )}
      {...props}
    />
  );
}

/* ----------------------------- 版面 ----------------------------- */

export function Card({ className, children, ...rest }: ComponentProps<"div">) {
  return (
    <div className={cx("sticker p-5", className)} {...rest}>
      {children}
    </div>
  );
}

const BADGE: Record<Tone, string> = {
  pink: "bg-pink-soft text-ink",
  yellow: "bg-yellow-soft text-ink",
  mint: "bg-mint-soft text-ink",
  sky: "bg-sky-soft text-ink",
  grape: "bg-grape-soft text-ink",
  white: "bg-white text-ink",
  ink: "bg-ink text-white",
};

export function Badge({ tone = "yellow", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span
      className={cx(
        "badge inline-flex items-center gap-1 rounded-full border-2 border-ink px-3 py-0.5 text-sm font-bold",
        BADGE[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Field({
  label,
  hint,
  children,
  htmlFor,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-[15px] font-extrabold">
        {label}
      </label>
      {children}
      {hint && <p className="text-sm text-ink-soft">{hint}</p>}
    </div>
  );
}

export function Alert({ tone = "pink", children }: { tone?: "pink" | "mint" | "yellow"; children: ReactNode }) {
  const bg = tone === "pink" ? "bg-pink-soft" : tone === "mint" ? "bg-mint-soft" : "bg-yellow-soft";
  return (
    <div role={tone === "pink" ? "alert" : "status"} className={cx("rounded-2xl border-2 border-ink px-4 py-3 font-bold", bg)}>
      {children}
    </div>
  );
}

/* ----------------------------- 頭像 ----------------------------- */

export function Avatar({
  emoji,
  name,
  bg,
  size = 48,
  className,
  ring = true,
}: {
  emoji: string;
  /** 有給時，專業風格改顯示姓名首字 */
  name?: string;
  bg: string;
  size?: number;
  className?: string;
  ring?: boolean;
}) {
  return (
    <span
      className={cx("avatar inline-grid shrink-0 place-items-center rounded-full", ring && "border-[2.5px] border-ink", className)}
      style={{ width: size, height: size, background: bg, fontSize: size * 0.52, lineHeight: 1 }}
      aria-hidden
    >
      {name ? <AvatarFace emoji={emoji} name={name} /> : emoji}
    </span>
  );
}

/** 頭像內容：活潑風格顯示動物，專業風格顯示姓名首字 */
export function AvatarFace({ emoji, name }: { emoji: string; name: string }) {
  return (
    <>
      <span className="emo">{emoji}</span>
      <span className="ico text-[0.8em]">{[...name.trim()][0]?.toUpperCase()}</span>
    </>
  );
}

/* ----------------------------- 裝飾 ----------------------------- */

/** 漂浮的紙花／星星裝飾（純 CSS/SVG，不影響效能） */
export function Confetti({ className, dense }: { className?: string; dense?: boolean }) {
  const items = [
    { x: "6%", y: "12%", c: "#ffc93c", s: 22, shape: "star", d: 0 },
    { x: "88%", y: "8%", c: "#4d8dff", s: 18, shape: "circle", d: 1.2 },
    { x: "78%", y: "30%", c: "#ff5a7a", s: 14, shape: "squiggle", d: 2.1 },
    { x: "12%", y: "46%", c: "#1fbf9a", s: 16, shape: "circle", d: 0.6 },
    { x: "92%", y: "62%", c: "#8b5cf6", s: 20, shape: "star", d: 1.8 },
    { x: "4%", y: "80%", c: "#ff8f5a", s: 14, shape: "squiggle", d: 2.6 },
    ...(dense
      ? [
          { x: "45%", y: "6%", c: "#1fbf9a", s: 12, shape: "circle", d: 0.9 },
          { x: "60%", y: "88%", c: "#ffc93c", s: 18, shape: "star", d: 1.4 },
          { x: "30%", y: "92%", c: "#4d8dff", s: 14, shape: "squiggle", d: 2.2 },
        ]
      : []),
  ];
  return (
    <div aria-hidden className={cx("deco pointer-events-none absolute inset-0 overflow-hidden", className)}>
      {items.map((it, i) => (
        <span
          key={i}
          className="absolute animate-float"
          style={{ left: it.x, top: it.y, animationDelay: `${it.d}s` }}
        >
          <Shape kind={it.shape} color={it.c} size={it.s} />
        </span>
      ))}
    </div>
  );
}

function Shape({ kind, color, size }: { kind: string; color: string; size: number }) {
  if (kind === "star")
    return (
      <svg width={size} height={size} viewBox="0 0 24 24">
        <path
          d="m12 2 2.6 6.4L21 9l-5 4.4L17.5 20 12 16.6 6.5 20 8 13.4 3 9l6.4-.6L12 2Z"
          fill={color}
          stroke="#2b2140"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </svg>
    );
  if (kind === "squiggle")
    return (
      <svg width={size * 2} height={size} viewBox="0 0 40 20">
        <path d="M2 10c4-8 8-8 12 0s8 8 12 0 8-8 12 0" fill="none" stroke={color} strokeWidth="4" strokeLinecap="round" />
      </svg>
    );
  return (
    <svg width={size} height={size} viewBox="0 0 20 20">
      <circle cx="10" cy="10" r="8" fill={color} stroke="#2b2140" strokeWidth="2" />
    </svg>
  );
}

export const MODE_LABEL = { gala: "晚宴模式", forum: "論壇模式", fair: "園遊會模式" } as const;
export const MODE_EMOJI = { gala: "🥂", forum: "🎤", fair: "🎪" } as const;
