"use client";

import { useActionState, useState } from "react";
import { Alert, Button, Field, cx } from "@/components/ui";
import type { FormState } from "@/app/admin/actions";
import { POINTS, TIME_LIMITS } from "@/lib/quiz-options";

type Kind = "single" | "multi" | "truefalse";

export type QuizDefaults = {
  prompt?: string;
  kind?: Kind;
  options?: string;
  tf?: "t" | "f";
  timeLimitSec?: number;
  points?: number;
  speedBonus?: boolean;
  sort?: number;
};

const KINDS: { v: Kind; t: string; d: string }[] = [
  { v: "single", t: "☝️ 單選", d: "一個正解" },
  { v: "multi", t: "✌️ 複選", d: "全對才得分" },
  { v: "truefalse", t: "⭕ 是非", d: "對或錯" },
];

export default function QuizForm({
  action,
  defaults = {},
  submitLabel,
  resetOnSuccess,
  locked,
}: {
  action: (s: FormState, f: FormData) => Promise<FormState>;
  defaults?: QuizDefaults;
  submitLabel: string;
  resetOnSuccess?: boolean;
  /** 已有人作答：題型與選項數量不能改 */
  locked?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const [kind, setKind] = useState<Kind>(defaults.kind ?? "single");

  return (
    <form action={formAction} className="space-y-4" key={resetOnSuccess && state?.ok ? state.ok : undefined}>
      <Field label="題目" htmlFor="quiz-prompt">
        <textarea
          id="quiz-prompt"
          name="prompt"
          required
          maxLength={120}
          rows={2}
          className="input font-semibold"
          defaultValue={defaults.prompt}
          placeholder="例如：公司今年的吉祥物是哪一種動物？"
        />
      </Field>

      <fieldset disabled={locked}>
        <legend className="mb-2 text-[15px] font-extrabold">題型{locked && <span className="ml-2 text-sm text-ink-soft">（已有人作答，不能更改）</span>}</legend>
        <input type="hidden" name="kind" value={kind} />
        <div className="grid grid-cols-3 gap-3">
          {KINDS.map((k) => (
            <button
              key={k.v}
              type="button"
              aria-pressed={kind === k.v}
              onClick={() => setKind(k.v)}
              className={cx(
                "focus-ring rounded-3xl border-[2.5px] border-ink p-3 text-left disabled:opacity-50",
                kind === k.v ? "bg-yellow shadow-[0_4px_0_#2b2140]" : "bg-white",
              )}
            >
              <span className="block font-black">{k.t}</span>
              <span className="text-sm font-semibold text-ink-soft">{k.d}</span>
            </button>
          ))}
        </div>
      </fieldset>

      {kind === "truefalse" ? (
        <fieldset>
          <legend className="mb-2 text-[15px] font-extrabold">正確答案</legend>
          <div className="flex gap-3">
            {[
              { v: "t", t: "⭕ 對" },
              { v: "f", t: "❌ 錯" },
            ].map((o) => (
              <label key={o.v} className="flex cursor-pointer items-center gap-2 rounded-full border-[2.5px] border-ink bg-white px-4 py-2 font-bold has-[:checked]:bg-mint has-[:checked]:text-white">
                <input type="radio" name="tf" value={o.v} defaultChecked={(defaults.tf ?? "t") === o.v} className="accent-ink" />
                {o.t}
              </label>
            ))}
          </div>
        </fieldset>
      ) : (
        <Field
          label="選項（一行一個，2–6 個）"
          htmlFor="quiz-options"
          hint={kind === "multi" ? "每個正確答案前面都加「*」，答題者須全部選對才得分" : "正確答案前面加「*」"}
        >
          <textarea
            id="quiz-options"
            name="options"
            rows={5}
            required
            className="input font-semibold"
            defaultValue={defaults.options}
            placeholder={kind === "multi" ? "* 永不信任，持續驗證\n* 最小權限\n內網一律信任" : "🐼 熊貓\n* 🦊 狐狸\n🐧 企鵝\n🐨 無尾熊"}
          />
        </Field>
      )}
      {locked && kind !== "truefalse" && <p className="text-sm font-semibold text-ink-soft">已有人作答：可以改選項文字與正解（會自動重新計分），但不能增減選項。</p>}

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="作答時間" htmlFor="quiz-time">
          <select id="quiz-time" name="timeLimitSec" className="input" defaultValue={defaults.timeLimitSec ?? 20}>
            {TIME_LIMITS.map((s) => (
              <option key={s} value={s}>
                ⏱ {s} 秒
              </option>
            ))}
          </select>
        </Field>
        <Field label="配分" htmlFor="quiz-points">
          <select id="quiz-points" name="points" className="input" defaultValue={defaults.points ?? 1000}>
            {POINTS.map((p) => (
              <option key={p} value={p}>
                {p} 分{p === 2000 ? "（加倍題）" : ""}
              </option>
            ))}
          </select>
        </Field>
        <Field label="排序" htmlFor="quiz-sort" hint="小的在前">
          <input id="quiz-sort" name="sort" type="number" min={0} max={999} className="input" defaultValue={defaults.sort ?? 0} />
        </Field>
      </div>

      <label className="flex items-center gap-3 font-bold">
        <input type="checkbox" name="speedBonus" defaultChecked={defaults.speedBonus ?? true} className="h-5 w-5 accent-pink" />
        速度加成（越快答對分數越高，最後一秒答對拿一半）
      </label>

      {state?.error && <Alert>{state.error}</Alert>}
      {state?.ok && <Alert tone="mint">✓ {state.ok}</Alert>}
      <Button type="submit" disabled={pending}>
        {pending ? "儲存中…" : submitLabel}
      </Button>
    </form>
  );
}
