"use client";

import { useActionState, useState } from "react";
import { Alert, Button, Field, cx } from "@/components/ui";
import type { FormState } from "@/app/admin/actions";

export const BOOTH_EMOJIS = ["🎪", "🍿", "🍡", "🧋", "🍦", "🎯", "🎨", "🧸", "🎮", "📚", "🔬", "🤖", "💡", "🌱", "🎤", "🏆", "📸", "🧪"];

export type BoothDefaults = { name?: string; emoji?: string; description?: string; verifyMode?: "self" | "code" | "staff"; sort?: number };

export default function BoothForm({
  action,
  defaults = {},
  submitLabel,
  resetOnSuccess,
}: {
  action: (s: FormState, f: FormData) => Promise<FormState>;
  defaults?: BoothDefaults;
  submitLabel: string;
  resetOnSuccess?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const [emoji, setEmoji] = useState(defaults.emoji ?? "🎪");
  const [mode, setMode] = useState<"self" | "code" | "staff">(defaults.verifyMode ?? "self");

  return (
    <form
      action={formAction}
      className="space-y-4"
      // 新增成功後清空表單，方便連續新增多個攤位
      key={resetOnSuccess && state?.ok ? state.ok : undefined}
    >
      <fieldset>
        <legend className="mb-2 text-[15px] font-extrabold">圖示</legend>
        <input type="hidden" name="emoji" value={emoji} />
        <div className="flex flex-wrap gap-2">
          {BOOTH_EMOJIS.map((e) => (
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

      <div className="grid gap-4 sm:grid-cols-[1fr_110px]">
        <Field label="攤位名稱" htmlFor="booth-name">
          <input id="booth-name" name="name" required maxLength={30} className="input" defaultValue={defaults.name} placeholder="例如：AI 創新館" />
        </Field>
        <Field label="排序" htmlFor="booth-sort" hint="小的在前">
          <input id="booth-sort" name="sort" type="number" min={0} max={999} className="input" defaultValue={defaults.sort ?? 0} />
        </Field>
      </div>
      <Field label="一句話介紹（選填）" htmlFor="booth-desc">
        <input id="booth-desc" name="description" maxLength={80} className="input" defaultValue={defaults.description} placeholder="現場體驗互動機器人" />
      </Field>

      <fieldset>
        <legend className="mb-2 text-[15px] font-extrabold">集章方式</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          {(
            [
              { v: "self", t: "📱 掃碼即集章", d: "最快速；QR 被拍照外傳時無法防範" },
              { v: "code", t: "🔢 掃碼 + 4 碼驗證碼", d: "由攤位人員口頭告知，可確認真的到過攤位" },
              { v: "staff", t: "🙋 工作人員集章", d: "來賓出示集章 QR，攤位人員用工作人員連結掃描；最確實" },
            ] as const
          ).map((o) => (
            <label
              key={o.v}
              className={cx(
                "flex cursor-pointer flex-col gap-1 rounded-3xl border-[2.5px] border-ink p-3 has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-sky",
                mode === o.v ? "bg-yellow shadow-[0_4px_0_#2b2140]" : "bg-white",
              )}
            >
              {/* 用 defaultChecked：儲存後 React 會重設表單，受控的 checked 會跳回第一次渲染的值，下次儲存就把集章方式改回去 */}
              <input type="radio" name="verifyMode" value={o.v} defaultChecked={(defaults.verifyMode ?? "self") === o.v} onChange={() => setMode(o.v)} className="sr-only" />
              <span className="font-black">{o.t}</span>
              <span className="text-sm font-semibold text-ink-soft">{o.d}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {state?.error && <Alert>{state.error}</Alert>}
      {state?.ok && <Alert tone="mint">✓ {state.ok}</Alert>}
      <Button type="submit" disabled={pending}>
        {pending ? "儲存中…" : submitLabel}
      </Button>
    </form>
  );
}
