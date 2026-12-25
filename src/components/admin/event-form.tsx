"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import type { EventMode, EventModules } from "@/db/schema";
import type { CheckinOptions, IdentityMode } from "@/lib/checkin-fields";
import { MODULE_DEFAULTS, MODULE_INFO, boothLabel, type ModuleKey } from "@/lib/modules";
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
  boothsEnabled?: boolean;
  modules?: EventModules;
  hasPassword?: boolean;
  status?: "draft" | "live" | "ended";
  checkin?: CheckinOptions;
  /** 已有簽到或報名資料時的說明；有值就不能改簽到資料 */
  checkinLocked?: string | null;
};

/** 研討會用的沉穩主題色 */
const PRO_COLORS = ["#1f4e79", "#0f5c66", "#1d5c45", "#4a3f8c", "#7a2438", "#8a4b14", "#3b4856", "#16212e"];
const COLORS = ["#ff5a7a", "#ff8f5a", "#ffb81c", "#1fbf9a", "#4d8dff", "#8b5cf6", "#e0457b", "#2b2140"];

const IDENTITY_LABEL: Record<IdentityMode, string> = {
  name_employee: "姓名 + 員工編號（企業活動）",
  name_phone: "姓名 + 手機號碼（研討會、公開活動）",
  name_email: "姓名 + Email",
  nickname: "只填暱稱（公開活動，無法嚴格防重複）",
};

/** 新活動的預設簽到資料：研討會用姓名＋手機（外部來賓沒有員編） */
const IDENTITY_DEFAULT: Record<EventMode, IdentityMode> = { gala: "name_employee", forum: "name_phone", fair: "name_employee" };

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
  const [identity, setIdentity] = useState<IdentityMode>(defaults.checkin?.mode ?? IDENTITY_DEFAULT[defaults.mode ?? "gala"]);
  const [extras, setExtras] = useState(() => {
    const c = defaults.checkin;
    return { opt_org: !!c?.org, opt_title: !!c?.title, opt_email: !!c?.email };
  });
  const passwordRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (state?.ok && passwordRef.current) passwordRef.current.value = "";
  }, [state]);
  const checkinLocked = !isNew && !!defaults.checkinLocked;
  const [mods, setMods] = useState<Record<ModuleKey, boolean>>(() => {
    const base = MODULE_DEFAULTS[defaults.mode ?? "gala"];
    return { ...base, ...defaults.modules, booths: defaults.boothsEnabled ?? base.booths };
  });

  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        // React 19 在 action 結束後會重設表單，讓模式、模組、簽到資料的畫面跳回舊值，再按一次儲存就會改回去。
        // 自行送出可避免重設；儲存失敗時已填的內容也會保留
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
      className="space-y-6"
    >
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
              <input type="radio" name="mode" value={m} checked={mode === m} onChange={() => {
                  setMode(m);
                  if (isNew) {
                    setMods(MODULE_DEFAULTS[m]);
                    setIdentity(IDENTITY_DEFAULT[m]);
                    // 還沒自訂顏色時，換成該模式的預設色
                    if ([...COLORS, ...PRO_COLORS].includes(color)) setColor((m === "forum" ? PRO_COLORS : COLORS)[0]);
                    setExtras({ opt_org: m === "forum", opt_title: m === "forum", opt_email: m === "forum" });
                  }
                }} className="sr-only" />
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
        {mode === "forum" && <p className="mb-3 text-sm font-semibold text-ink-soft">研討會採用專業風格，太亮的顏色會自動調深，確保文字清楚。</p>}
        <input type="hidden" name="themeColor" value={color} />
        <div className="flex flex-wrap items-center gap-3">
          {(mode === "forum" ? PRO_COLORS : COLORS).map((c) => (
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

      <fieldset>
        <legend className="mb-1 text-[15px] font-extrabold">活動模組</legend>
        <p className="mb-3 text-sm font-semibold text-ink-soft">勾選這場活動要用的功能；未勾選的功能不會出現在參加者手機與主持人控制台。</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {MODULE_INFO.map((m) => {
            const on = !!mods[m.key];
            return (
              <label
                key={m.key}
                className={cx(
                  "relative flex cursor-pointer items-start gap-3 rounded-3xl border-[2.5px] border-ink p-4 transition-transform has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-sky",
                  on ? "-translate-y-0.5 bg-mint-soft shadow-[0_4px_0_#2b2140]" : "bg-white",
                )}
              >
                <input
                  type="checkbox"
                  name={`mod_${m.key}`}
                  checked={on}
                  onChange={(e) => setMods((s) => ({ ...s, [m.key]: e.target.checked }))}
                  className="mt-1 h-5 w-5 shrink-0 accent-mint"
                />
                <span>
                  <span className="block font-black">
                    {m.emoji} {m.key === "booths" ? boothLabel(mode) : m.title}
                  </span>
                  <span className="text-sm font-semibold text-ink-soft">{m.desc}</span>
                </span>
                {m.soon && (
                  <span className="absolute right-3 top-3 rounded-full border-2 border-ink bg-yellow px-2 text-[11px] font-black">開發中</span>
                )}
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Logo 圖片網址（選填）" htmlFor="logoUrl">
          <input id="logoUrl" name="logoUrl" type="url" className="input" defaultValue={defaults.logoUrl} placeholder="https://…/logo.png" />
        </Field>
        <Field label="集滿幾章算完成（可抽獎）" htmlFor="stampGoal">
          <input id="stampGoal" name="stampGoal" type="number" min={1} max={50} className="input" defaultValue={defaults.stampGoal ?? 3} />
        </Field>
        <Field
          label="簽到必填資料"
          htmlFor="identityMode"
          hint={
            checkinLocked
              ? `🔒 ${defaults.checkinLocked}，不能再改（改了會無法防止重複簽到）`
              : "用於防止同一人重複簽到，抽獎、領獎時也用來核對身分；有人簽到或匯入報名名單後就不能再改"
          }
        >
          <select
            id="identityMode"
            name="identityMode"
            className="input disabled:opacity-60"
            value={identity}
            onChange={(e) => setIdentity(e.target.value as IdentityMode)}
            disabled={checkinLocked}
          >
            {(Object.keys(IDENTITY_LABEL) as IdentityMode[]).map((m) => (
              <option key={m} value={m}>
                {IDENTITY_LABEL[m]}
              </option>
            ))}
          </select>
        </Field>
        <fieldset className="sm:col-span-2" disabled={checkinLocked}>
          <legend className="mb-2 text-[15px] font-extrabold">選填資料（參加者可不填）</legend>
          <div className="flex flex-wrap gap-3">
            {(
              [
                ["opt_org", "服務單位"],
                ["opt_title", "職稱"],
                ...(identity === "name_email" ? [] : [["opt_email", "Email"]]),
              ] as [keyof typeof extras, string][]
            ).map(([name, label]) => (
              <label
                key={name}
                className={cx(
                  "flex items-center gap-2 rounded-2xl border-[2.5px] border-ink bg-white px-4 py-2 font-bold",
                  checkinLocked ? "opacity-60" : "cursor-pointer",
                )}
              >
                <input
                  type="checkbox"
                  name={name}
                  checked={extras[name]}
                  onChange={(e) => setExtras((s) => ({ ...s, [name]: e.target.checked }))}
                  className="h-5 w-5 accent-mint"
                />
                {label}
              </label>
            ))}
          </div>
          <p className="mt-2 text-sm font-semibold text-ink-soft">會出現在簽到表單與出席名單、得獎報表中。屬個資，請只收需要的欄位。</p>
        </fieldset>
        <Field
          label="進入密碼（選填）"
          htmlFor="accessPassword"
          hint={defaults.hasPassword ? "目前已設定密碼；留空表示不變更" : "留空代表公開活動"}
        >
          <input ref={passwordRef} id="accessPassword" name="accessPassword" type="text" autoComplete="off" className="input" />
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
