"use client";

import { useActionState, useState } from "react";
import { Alert, Button, Field, cx } from "@/components/ui";
import type { FormState } from "@/app/admin/actions";

type Kind = "single" | "multi" | "rating";
type Chart = "bar" | "pie" | "percent";
type ResultMode = "live" | "after_close" | "hidden";

export type PollDefaults = {
  title?: string;
  kind?: Kind;
  options?: string;
  maxChoices?: number;
  allowChange?: boolean;
  resultMode?: ResultMode;
  chart?: Chart;
  sort?: number;
};

const KINDS: { v: Kind; t: string; d: string }[] = [
  { v: "single", t: "☝️ 單選", d: "選一個" },
  { v: "multi", t: "✌️ 複選", d: "可選多個" },
  { v: "rating", t: "⭐ 評分", d: "1–5 顆星" },
];
const CHARTS: { v: Chart; t: string }[] = [
  { v: "bar", t: "📊 長條圖" },
  { v: "pie", t: "🥧 圓餅圖" },
  { v: "percent", t: "💯 大字百分比" },
];

export default function PollForm({
  action,
  defaults = {},
  submitLabel,
  resetOnSuccess,
  locked,
}: {
  action: (s: FormState, f: FormData) => Promise<FormState>;
  defaults?: PollDefaults;
  submitLabel: string;
  resetOnSuccess?: boolean;
  /** 已有人投票：題型與選項數量不能改 */
  locked?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const [kind, setKind] = useState<Kind>(defaults.kind ?? "single");
  const [chart, setChart] = useState<Chart>(defaults.chart ?? "bar");

  return (
    <form action={formAction} className="space-y-4" key={resetOnSuccess && state?.ok ? state.ok : undefined}>
      <Field label="題目" htmlFor="poll-title">
        <input id="poll-title" name="title" required maxLength={80} className="input" defaultValue={defaults.title} placeholder="例如：今天最期待哪一場演講？" />
      </Field>

      <fieldset disabled={locked}>
        <legend className="mb-2 text-[15px] font-extrabold">題型{locked && <span className="ml-2 text-sm text-ink-soft">（已有人投票，不能更改）</span>}</legend>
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

      {kind !== "rating" && (
        <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
          <Field label="選項（一行一個，最多 12 個）" htmlFor="poll-options" hint="開頭可加表情符號，例如「🍕 披薩」">
            <textarea
              id="poll-options"
              name="options"
              rows={5}
              required
              className="input font-semibold"
              defaultValue={defaults.options}
              placeholder={"🤖 AI 應用\n☁️ 雲端架構\n🔐 資訊安全"}
            />
          </Field>
          {kind === "multi" && (
            <Field label="最多可選" htmlFor="poll-max">
              <input id="poll-max" name="maxChoices" type="number" min={2} max={12} className="input" defaultValue={Math.max(2, defaults.maxChoices ?? 2)} />
            </Field>
          )}
        </div>
      )}
      {locked && kind !== "rating" && <p className="text-sm font-semibold text-ink-soft">已有人投票：可以修改選項文字，但不能增減選項。</p>}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="結果公布" htmlFor="poll-result">
          <select id="poll-result" name="resultMode" className="input" defaultValue={defaults.resultMode ?? "live"}>
            <option value="live">即時公布（邊投邊看）</option>
            <option value="after_close">截止後公布（避免從眾）</option>
            <option value="hidden">不公布（僅後台可看）</option>
          </select>
        </Field>
        <Field label="排序" htmlFor="poll-sort" hint="小的在前">
          <input id="poll-sort" name="sort" type="number" min={0} max={999} className="input" defaultValue={defaults.sort ?? 0} />
        </Field>
      </div>

      {kind !== "rating" && (
        <fieldset>
          <legend className="mb-2 text-[15px] font-extrabold">大螢幕圖表</legend>
          <input type="hidden" name="chart" value={chart} />
          <div className="flex flex-wrap gap-2">
            {CHARTS.map((c) => (
              <button
                key={c.v}
                type="button"
                aria-pressed={chart === c.v}
                onClick={() => setChart(c.v)}
                className={cx("focus-ring rounded-full border-[2.5px] border-ink px-4 py-2 font-bold", chart === c.v ? "bg-yellow" : "bg-white")}
              >
                {c.t}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {kind === "rating" && <input type="hidden" name="chart" value="bar" />}

      <label className="flex items-center gap-3 font-bold">
        <input type="checkbox" name="allowChange" defaultChecked={defaults.allowChange} className="h-5 w-5 accent-pink" />
        允許截止前修改自己的選擇
      </label>

      {state?.error && <Alert>{state.error}</Alert>}
      {state?.ok && <Alert tone="mint">✓ {state.ok}</Alert>}
      <Button type="submit" disabled={pending}>
        {pending ? "儲存中…" : submitLabel}
      </Button>
    </form>
  );
}
