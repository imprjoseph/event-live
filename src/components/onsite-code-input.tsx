"use client";

import { cx } from "@/components/ui";

/** 4 位數報到碼輸入：一個真正的 input（支援貼上、自動填入），外觀是 4 個格子 */
export function OnsiteCodeInput({
  id,
  value,
  onChange,
  autoFocus,
  className,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  autoFocus?: boolean;
  className?: string;
}) {
  return (
    <div className={cx("group relative mx-auto w-full max-w-[280px]", className)}>
      <input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 4))}
        inputMode="numeric"
        pattern="\d{4}"
        autoComplete="one-time-code"
        maxLength={4}
        autoFocus={autoFocus}
        aria-describedby={`${id}-hint`}
        className="absolute inset-0 z-10 h-full w-full cursor-text opacity-0"
      />
      <div className="grid grid-cols-4 gap-3" aria-hidden>
        {[0, 1, 2, 3].map((i) => {
          const active = i === Math.min(value.length, 3);
          return (
            <span
              key={i}
              className={cx(
                "code-cell grid aspect-[4/5] place-items-center rounded-2xl border-[2.5px] border-ink bg-white font-display text-4xl font-bold transition-transform",
                value[i] && "-translate-y-0.5 bg-yellow shadow-[0_3px_0_#2b2140]",
                active && "group-has-[input:focus]:outline group-has-[input:focus]:outline-3 group-has-[input:focus]:outline-sky",
              )}
            >
              {value[i] ?? ""}
            </span>
          );
        })}
      </div>
      <span id={`${id}-hint`} className="sr-only">
        請輸入 4 位數字
      </span>
    </div>
  );
}
