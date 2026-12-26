"use client";

import { E } from "@/components/icons";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Avatar, Button } from "@/components/ui";
import { OnsiteCodeInput } from "@/components/onsite-code-input";
import { avatarBg } from "@/lib/avatars";
import { api } from "@/lib/client-fetch";

/** 已簽到者輸入報到碼。4 碼輸入完自動送出 */
export default function OnsiteForm({ code, name, avatar }: { code: string; name: string; avatar: string }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inflight = useRef(false);

  async function submit(v = value) {
    if (inflight.current) return;
    if (!/^\d{4}$/.test(v)) {
      setError("請輸入 4 位數字報到碼");
      return;
    }
    inflight.current = true;
    setBusy(true);
    setError(null);
    const res = await api<{ already: boolean }>(`/api/e/${code}/onsite`, { method: "POST", code, body: JSON.stringify({ code: v }) });
    if (res.ok) {
      navigator.vibrate?.(80);
      router.refresh();
      return;
    }
    inflight.current = false;
    setBusy(false);
    setValue("");
    setError(res.error.message);
    document.getElementById("f-onsite")?.focus();
  }

  return (
    <form
      className="sticker space-y-5 p-5 animate-rise"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      noValidate
    >
      <div className="flex items-center gap-3">
        <Avatar name={name} emoji={avatar} bg={avatarBg(avatar)} size={52} />
        <div className="min-w-0">
          <p className="text-sm font-bold text-ink-soft">已簽到</p>
          <p className="truncate text-xl font-black">{name}</p>
        </div>
      </div>
      <div className="text-center">
        <label htmlFor="f-onsite" className="block text-xl font-black">
          輸入現場<span className="highlight">報到碼</span>
        </label>
        <p className="mt-1 text-sm font-semibold text-ink-soft">請看大螢幕或現場公告的 4 位數字</p>
      </div>
      <OnsiteCodeInput
        id="f-onsite"
        value={value}
        autoFocus
        onChange={(v) => {
          setValue(v);
          if (v.length === 4) submit(v);
        }}
      />
      {error && <Alert>{error}</Alert>}
      <Button type="submit" block size="lg" disabled={busy || value.length < 4}>
        {busy ? "報到中…" : <>完成報到<E> 📍</E></>}
      </Button>
    </form>
  );
}
