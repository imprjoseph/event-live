"use client";

import { useActionState, useState } from "react";
import { Alert, Button, Field } from "@/components/ui";
import type { FormState } from "@/app/admin/actions";
import { RETENTION_CHOICES } from "@/lib/retention";

export function RetentionForm({ action, days }: { action: (s: FormState, f: FormData) => Promise<FormState>; days: number }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction} className="space-y-3">
      <fieldset>
        <legend className="mb-2 text-[15px] font-extrabold">活動結束後保留</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {RETENTION_CHOICES.map((d) => (
            <label
              key={d}
              className="flex cursor-pointer items-center justify-center rounded-2xl border-2 border-ink/20 bg-white px-3 py-2 font-bold has-[:checked]:border-ink has-[:checked]:bg-yellow has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-sky"
            >
              <input type="radio" name="days" value={d} defaultChecked={d === days} className="sr-only" />
              <span className="font-display">{d}</span>&nbsp;天
            </label>
          ))}
        </div>
      </fieldset>
      {state?.error && <Alert>{state.error}</Alert>}
      {state?.ok && <Alert tone="mint">{state.ok}</Alert>}
      <Button type="submit" tone="white" size="sm" disabled={pending}>
        {pending ? "儲存中…" : "儲存"}
      </Button>
    </form>
  );
}

export function AnonymizeForm({ action, code }: { action: (s: FormState, f: FormData) => Promise<FormState>; code: string }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const [typed, setTyped] = useState("");
  const match = typed.trim().toLowerCase() === code.toLowerCase();
  return (
    <form action={formAction} className="space-y-3">
      <Field label={`輸入活動網址代碼「${code}」確認`} htmlFor="anon-confirm" hint="清除後無法復原，報名名單與簽到資料都會消失">
        <input
          id="anon-confirm"
          name="confirm"
          autoComplete="off"
          spellCheck={false}
          className="input font-display"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder={code}
        />
      </Field>
      {state?.error && <Alert>{state.error}</Alert>}
      {state?.ok && <Alert tone="mint">{state.ok}</Alert>}
      <Button type="submit" disabled={!match || pending}>
        {pending ? "清除中…" : "🧹 立即清除個資"}
      </Button>
    </form>
  );
}
