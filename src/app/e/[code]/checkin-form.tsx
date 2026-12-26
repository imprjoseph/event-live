"use client";

import { useIsPro } from "@/components/tone";
import { E } from "@/components/icons";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import type { CheckinField } from "@/db/schema";
import { Alert, Avatar, Button, Field, cx } from "@/components/ui";
import { AVATARS, avatarBg } from "@/lib/avatars";
import { validateCheckinFields } from "@/lib/checkin-validate";
import { api, loadToken, saveToken } from "@/lib/client-fetch";
import { OnsiteCodeInput } from "@/components/onsite-code-input";

const noopSubscribe = () => () => {};

type Props = {
  code: string;
  fields: CheckinField[];
  needsPassword: boolean;
  next?: string | null;
  /** 現場報到頁：多一個報到碼欄位，簽到與現場報到一次完成 */
  onsite?: boolean;
};

export default function CheckinForm({ code, fields, needsPassword, next, onsite }: Props) {
  const router = useRouter();
  const pro = useIsPro();
  const [values, setValues] = useState<Record<string, string>>({});
  const [displayName, setDisplayName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [avatar, setAvatar] = useState<string>(() => AVATARS[Math.floor(Math.random() * 8)]);
  const [password, setPassword] = useState("");
  const [onsiteCode, setOnsiteCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const inflight = useRef(false);
  // null = 伺服器端渲染（尚未知道）；true/false = 瀏覽器是否有 localStorage 備份 token
  const hasStoredToken = useSyncExternalStore(
    noopSubscribe,
    () => !!loadToken(code),
    () => null,
  );
  const restoring = hasStoredToken === null || (hasStoredToken && !restoreFailed);

  // Cookie 被清掉但 localStorage 還有備份 → 自動恢復身分
  useEffect(() => {
    if (!hasStoredToken) return;
    api<{ participantId: string }>(`/api/e/${code}/session`, { method: "POST", code, retries: 1 }).then((r) => {
      if (r.ok) router.replace(next ?? `/e/${code}/home`);
      else setRestoreFailed(true);
    });
  }, [code, router, hasStoredToken, next]);

  const nameKey = fields.find((f) => f.key === "name" || f.key === "nickname")?.key;
  const shownName = nameTouched ? displayName : (nameKey ? values[nameKey] ?? "" : displayName).slice(0, 16);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (inflight.current) return; // 防止連點重複送出
    setError(null);
    if (onsite && !/^\d{4}$/.test(onsiteCode)) {
      setError("請輸入 4 位數字報到碼");
      document.getElementById("f-onsite")?.focus();
      return;
    }
    const v = validateCheckinFields(fields, values);
    if (!v.ok) {
      setError(v.message);
      document.getElementById(`f-${v.field}`)?.focus();
      return;
    }
    if (!shownName.trim()) {
      setError("請輸入要顯示在大螢幕上的名稱");
      document.getElementById("f-display")?.focus();
      return;
    }
    inflight.current = true;
    setBusy(true);
    const res = await api<{ token: string; restored: boolean }>(`/api/e/${code}/checkin`, {
      method: "POST",
      code,
      body: JSON.stringify({ fields: v.values, displayName: shownName.trim(), avatar, password: password || undefined, onsiteCode: onsite ? onsiteCode : undefined }),
    });
    if (res.ok) {
      saveToken(code, res.data.token);
      router.replace(next ?? `/e/${code}/home${res.data.restored ? "?welcome=back" : "?welcome=1"}`);
      return;
    }
    inflight.current = false;
    setBusy(false);
    setError(res.error.message);
    // 頁面開著時主辦人改了簽到欄位：載入新欄位，已填的內容會保留
    if (res.error.code === "checkin_fields_changed" || res.error.code.startsWith("field:")) router.refresh();
    if (res.error.code === "wrong_onsite_code") {
      setOnsiteCode("");
      document.getElementById("f-onsite")?.focus();
    }
  }

  if (restoring) {
    return (
      <div className="sticker grid place-items-center p-10 text-lg font-bold" aria-live="polite">
        <span className="emo animate-wiggle text-4xl">🎈</span>
        <span className="mt-3">讀取中…</span>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="sticker space-y-5 p-5 animate-rise" noValidate>
      {onsite && (
        <div className="rounded-3xl border-[2.5px] border-ink bg-sky-soft p-4">
          <label htmlFor="f-onsite" className="block text-lg font-black">
            <E i="pin">📍</E> 現場報到碼
          </label>
          <p className="text-sm font-semibold text-ink-soft">請看大螢幕或現場公告的 4 位數字</p>
          <OnsiteCodeInput id="f-onsite" value={onsiteCode} onChange={setOnsiteCode} className="mt-3" />
        </div>
      )}

      <div className="flex items-center gap-3">
        {!pro && <span className="grid h-10 w-10 place-items-center rounded-full border-[2.5px] border-ink bg-yellow text-lg font-black">1</span>}
        <h2 className="text-xl font-black">
          {pro ? "填寫簽到資料" : <>快速<span className="highlight">簽到</span></>}
        </h2>
      </div>

      {fields.map((f) => (
        <Field key={f.key} label={f.label + (f.required ? "" : "（選填）")} htmlFor={`f-${f.key}`}>
          <input
            id={`f-${f.key}`}
            className="input"
            type={f.type === "tel" ? "tel" : f.type === "email" ? "email" : "text"}
            inputMode={f.type === "tel" ? "tel" : f.type === "email" ? "email" : undefined}
            autoComplete={f.key === "name" ? "name" : f.type === "email" ? "email" : f.type === "tel" ? "tel" : "off"}
            placeholder={f.placeholder}
            value={values[f.key] ?? ""}
            onChange={(e) => setValues((s) => ({ ...s, [f.key]: e.target.value }))}
            required={f.required}
            maxLength={80}
          />
        </Field>
      ))}

      {needsPassword && (
        <Field label="活動密碼" htmlFor="f-password" hint="密碼請見現場看板或邀請函">
          <input
            id="f-password"
            className="input"
            type="password"
            autoComplete="off"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
      )}

      {pro ? (
        <Field label="大螢幕顯示名稱" htmlFor="f-display" hint="會顯示在會場大螢幕，可改用英文名或稱呼">
          <input
            id="f-display"
            className="input"
            value={shownName}
            maxLength={16}
            onChange={(e) => {
              setNameTouched(true);
              setDisplayName(e.target.value);
            }}
          />
        </Field>
      ) : (
        <>
      <div className="flex items-center gap-3 pt-1">
        <span className="grid h-10 w-10 place-items-center rounded-full border-[2.5px] border-ink bg-mint text-lg font-black text-white">2</span>
        <h2 className="text-xl font-black">
          選個<span className="highlight">分身</span>
        </h2>
      </div>

      <div className="flex items-center gap-4 rounded-3xl border-[2.5px] border-dashed border-ink/40 bg-cream p-3">
        <Avatar emoji={avatar} bg={avatarBg(avatar)} size={64} className="animate-pop" key={avatar} />
        <div className="min-w-0 flex-1">
          <label htmlFor="f-display" className="text-sm font-bold text-ink-soft">
            大螢幕顯示名稱
          </label>
          <input
            id="f-display"
            className="input !min-h-11 mt-1"
            value={shownName}
            maxLength={16}
            placeholder="例如：小明"
            onChange={(e) => {
              setNameTouched(true);
              setDisplayName(e.target.value);
            }}
          />
        </div>
      </div>

      <fieldset>
        <legend className="sr-only">選擇頭像</legend>
        <div className="grid grid-cols-6 gap-2">
          {AVATARS.map((a) => (
            <button
              key={a}
              type="button"
              aria-label={`頭像 ${a}`}
              aria-pressed={a === avatar}
              onClick={() => setAvatar(a)}
              className={cx(
                "focus-ring grid aspect-square place-items-center rounded-2xl border-2 text-2xl transition-transform",
                a === avatar ? "scale-110 border-ink bg-yellow shadow-[0_3px_0_#2b2140]" : "border-transparent bg-white hover:border-ink/30",
              )}
            >
              {a}
            </button>
          ))}
        </div>
      </fieldset>
        </>
      )}

      {error && <Alert>{error}</Alert>}

      <Button type="submit" block size="lg" disabled={busy}>
        {busy ? "簽到中…" : onsite ? <>完成報到<E> 📍</E></> : <>完成簽到<E> 🎉</E></>}
      </Button>
    </form>
  );
}
