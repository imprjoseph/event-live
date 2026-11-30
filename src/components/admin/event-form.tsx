"use client";

import { useActionState, useState } from "react";
import type { EventMode } from "@/db/schema";
import { Alert, Button, Field, MODE_EMOJI, MODE_LABEL, cx } from "@/components/ui";
import type { FormState } from "@/app/admin/actions";

export type EventFormDefaults = {
  name?: string;
  tagline?: string;
  code?: string;
  mode?: EventMode;
  venue?: string;
  startsAt?: string;
  endsAt?: string;
  themeColor?: string;
  logoUrl?: string;
  stampGoal?: number;
  hasPassword?: boolean;
  status?: "draft" | "live" | "ended";
};

const COLORS = ["#ff5a7a", "#ff8f5a", "#ffb81c", "#1fbf9a", "#4d8dff", "#8b5cf6", "#e0457b", "#2b2140"];

export default function EventForm({
  action,
  defaults = {},
  isNew,
}: {
  action: (s: FormState, f: FormData) => Promise<FormState>;
  defaults?: EventFormDefaults;
  isNew?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const [mode, setMode] = useState<EventMode>(defaults.mode ?? "gala");
  const [color, setColor] = useState(defaults.themeColor ?? "#ff5a7a");

  return (
    <form action={formAction} className="space-y-6">
      <fieldset className="space-y-2">
        <legend className="mb-2 text-[15px] font-extrabold">活動模式</legend>
        <div className="grid grid-cols-3 gap-3">
          {(["gala", "forum", "fair"] as const).map((m) => (
            <label
              key={m}
              className={cx(
                "flex cursor-pointer flex-col items-center gap-1 rounded-3xl border-[2.5px] border-ink p-4 text-center font-bold transition-transform has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-sky",
                mode === m ? "-translate-y-1 bg-yellow shadow-[0_5px_0_#2b2140]" : "bg-white",
              )}
            >
              <input type="radio" name="mode" value={m} checked={mode === m} onChange={() => setMode(m)} className="sr-only" />
              <span className="text-3xl">{MODE_EMOJI[m]}</span>
              {MODE_LABEL[m]}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="活動名稱" htmlFor="name">
          <input id="name" name="name" required className="input" defaultValue={defaults.name} placeholder="2026 好日子尾牙" />
        </Field>
        <Field label="活動代碼（網址）" htmlFor="code" hint={isNew ? "留空會自動產生，例如 /e/demo" : "代碼建立後不可修改"}>
          <input
            id="code"
            name="code"
            className="input font-display"
            defaultValue={defaults.code}
            placeholder="year-end-2026"
            disabled={!isNew}
            pattern="[a-z0-9\-]{3,24}"
          />
        </Field>
        <Field label="副標題" htmlFor="tagline">
          <input id="tagline" name="tagline" className="input" defaultValue={defaults.tagline} placeholder="一起嗨翻今晚！" />
        </Field>
        <Field label="場地" htmlFor="venue">
          <input id="venue" name="venue" className="input" defaultValue={defaults.venue} placeholder="台北國際會議中心 3F" />
        </Field>
        <Field label="開始時間" htmlFor="startsAt">
          <input id="startsAt" name="startsAt" type="datetime-local" className="input" defaultValue={defaults.startsAt} />
        </Field>
        <Field label="結束時間" htmlFor="endsAt">
          <input id="endsAt" name="endsAt" type="datetime-local" className="input" defaultValue={defaults.endsAt} />
        </Field>
      </div>

      <fieldset>
        <legend className="mb-2 text-[15px] font-extrabold">主題色</legend>
        <input type="hidden" name="themeColor" value={color} />
        <div className="flex flex-wrap items-center gap-3">
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`主題色 ${c}`}
              aria-pressed={color === c}
              onClick={() => setColor(c)}
              className={cx("focus-ring h-11 w-11 rounded-full border-[2.5px] border-ink transition-transform", color === c && "scale-110 shadow-[0_4px_0_#2b2140]")}
              style={{ background: c }}
            />
          ))}
          <label className="flex items-center gap-2 text-sm font-bold">
            自訂
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-11 w-14 cursor-pointer rounded-xl border-[2.5px] border-ink" />
          </label>
        </div>
      </fieldset>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Logo 圖片網址（選填）" htmlFor="logoUrl">
          <input id="logoUrl" name="logoUrl" type="url" className="input" defaultValue={defaults.logoUrl} placeholder="https://…/logo.png" />
        </Field>
        <Field label="集滿幾章可抽獎" htmlFor="stampGoal">
          <input id="stampGoal" name="stampGoal" type="number" min={1} max={50} className="input" defaultValue={defaults.stampGoal ?? 3} />
        </Field>
        {isNew && (
          <Field label="簽到識別方式" htmlFor="identityMode" hint="用於防止同一人重複簽到；手機與 Email 屬個資，請依需要選擇">
            <select id="identityMode" name="identityMode" className="input" defaultValue="name_employee">
              <option value="name_employee">姓名 + 員工編號（企業活動）</option>
              <option value="name_phone">姓名 + 手機號碼</option>
              <option value="name_email">姓名 + Email</option>
              <option value="nickname">只填暱稱（公開活動，無法嚴格防重複）</option>
            </select>
          </Field>
        )}
        <Field
          label="進入密碼（選填）"
          htmlFor="accessPassword"
          hint={defaults.hasPassword ? "目前已設定密碼；留空表示不變更" : "留空代表公開活動"}
        >
          <input id="accessPassword" name="accessPassword" type="text" autoComplete="off" className="input" />
        </Field>
        {defaults.hasPassword && (
          <label className="flex items-center gap-2 self-end pb-3 font-bold">
            <input type="checkbox" name="clearPassword" className="h-5 w-5 accent-pink" /> 移除進入密碼
          </label>
        )}
        {!isNew && (
          <Field label="活動狀態" htmlFor="status">
            <select id="status" name="status" className="input" defaultValue={defaults.status}>
              <option value="draft">草稿</option>
              <option value="live">進行中</option>
              <option value="ended">已結束（停止簽到）</option>
            </select>
          </Field>
        )}
      </div>

      {state?.error && <Alert>{state.error}</Alert>}
      {state?.ok && <Alert tone="mint">✓ {state.ok}</Alert>}

      <Button type="submit" disabled={pending} size="lg">
        {pending ? "儲存中…" : isNew ? "建立活動 🎉" : "儲存設定"}
      </Button>
    </form>
  );
}
