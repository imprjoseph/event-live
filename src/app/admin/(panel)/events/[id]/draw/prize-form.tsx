"use client";

import { useActionState, useState } from "react";
import type { DrawAnimation, PrizePool } from "@/db/schema";
import { Alert, Button, Field, cx } from "@/components/ui";
import type { FormState } from "@/app/admin/actions";

const EMOJIS = ["🎁", "🏆", "💰", "📱", "💻", "🎧", "⌚", "📷", "🎮", "✈️", "🧧", "🍱", "☕", "🧸", "🚲", "🎫"];
const ANIMS: { v: DrawAnimation; t: string; d: string }[] = [
  { v: "box", t: "🗳️ 摸彩箱", d: "箱子搖一搖，彩券一張張飛出" },
  { v: "balls", t: "🔮 彩球機", d: "彩球翻滾，掉出得主球" },
  { v: "slot", t: "🎰 拉霸機", d: "名字滾輪轉動後逐一停下" },
];

export type PrizeDefaults = {
  name?: string;
  emoji?: string;
  quantity?: number;
  pool?: PrizePool;
  animation?: DrawAnimation;
  allowRepeatWinner?: boolean;
  sort?: number;
};

export default function PrizeForm({
  action,
  defaults = {},
  submitLabel,
  pools,
  resetOnSuccess,
}: {
  action: (s: FormState, f: FormData) => Promise<FormState>;
  defaults?: PrizeDefaults;
  submitLabel: string;
  pools: { v: PrizePool; t: string; disabled?: string }[];
  resetOnSuccess?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const [emoji, setEmoji] = useState(defaults.emoji ?? "🎁");
  const [anim, setAnim] = useState<DrawAnimation>(defaults.animation ?? "box");

  return (
    <form action={formAction} className="space-y-4" key={resetOnSuccess && state?.ok ? state.ok : undefined}>
      <fieldset>
        <legend className="mb-2 text-[15px] font-extrabold">圖示</legend>
        <input type="hidden" name="emoji" value={emoji} />
        <div className="flex flex-wrap gap-2">
          {EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              aria-label={`圖示 ${e}`}
              aria-pressed={emoji === e}
              onClick={() => setEmoji(e)}
              className={cx(
                "focus-ring grid h-11 w-11 place-items-center rounded-2xl border-2 text-2xl transition-transform",
                emoji === e ? "scale-110 border-ink bg-yellow shadow-[0_3px_0_#2b2140]" : "border-transparent bg-cream hover:border-ink/30",
              )}
            >
              {e}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-[1fr_110px_110px]">
        <Field label="獎項名稱" htmlFor="prize-name">
          <input id="prize-name" name="name" required maxLength={40} className="input" defaultValue={defaults.name} placeholder="例如：頭獎 iPhone" />
        </Field>
        <Field label="名額" htmlFor="prize-qty">
          <input id="prize-qty" name="quantity" type="number" min={1} max={1000} required className="input" defaultValue={defaults.quantity ?? 1} />
        </Field>
        <Field label="排序" htmlFor="prize-sort" hint="小的在前">
          <input id="prize-sort" name="sort" type="number" min={0} max={999} className="input" defaultValue={defaults.sort ?? 0} />
        </Field>
      </div>

      <Field label="抽獎資格" htmlFor="prize-pool">
        <select id="prize-pool" name="pool" className="input" defaultValue={defaults.pool ?? "all"}>
          {pools.map((p) => (
            <option key={p.v} value={p.v} disabled={!!p.disabled}>
              {p.t}
              {p.disabled ? `（${p.disabled}）` : ""}
            </option>
          ))}
        </select>
      </Field>

      <fieldset>
        <legend className="mb-2 text-[15px] font-extrabold">大螢幕動畫</legend>
        <input type="hidden" name="animation" value={anim} />
        <div className="grid gap-3 sm:grid-cols-3">
          {ANIMS.map((a) => (
            <button
              key={a.v}
              type="button"
              aria-pressed={anim === a.v}
              onClick={() => setAnim(a.v)}
              className={cx(
                "focus-ring flex flex-col gap-1 rounded-3xl border-[2.5px] border-ink p-3 text-left",
                anim === a.v ? "bg-yellow shadow-[0_4px_0_#2b2140]" : "bg-white",
              )}
            >
              <span className="font-black">{a.t}</span>
              <span className="text-sm font-semibold text-ink-soft">{a.d}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <label className="flex items-center gap-3 font-bold">
        <input type="checkbox" name="allowRepeatWinner" defaultChecked={defaults.allowRepeatWinner} className="h-5 w-5 accent-pink" />
        允許已中過其他獎的人再中此獎
      </label>

      {state?.error && <Alert>{state.error}</Alert>}
      {state?.ok && <Alert tone="mint">✓ {state.ok}</Alert>}
      <Button type="submit" disabled={pending}>
        {pending ? "儲存中…" : submitLabel}
      </Button>
    </form>
  );
}
