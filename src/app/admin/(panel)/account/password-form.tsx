"use client";

import { useActionState } from "react";
import { Alert, Button, Field } from "@/components/ui";
import { changePasswordAction } from "@/app/admin/member-actions";

export default function PasswordForm({ email }: { email: string }) {
  const [state, action, pending] = useActionState(changePasswordAction, undefined);
  return (
    <form action={action} className="mt-5 space-y-4" key={state?.ok}>
      <input type="email" name="username" value={email} autoComplete="username" readOnly hidden />
      <Field label="目前的密碼" htmlFor="current">
        <input id="current" name="current" type="password" required autoComplete="current-password" className="input" />
      </Field>
      <Field label="新密碼" htmlFor="password" hint="至少 10 個字元">
        <input id="password" name="password" type="password" required minLength={10} maxLength={72} autoComplete="new-password" className="input" />
      </Field>
      <Field label="再輸入一次新密碼" htmlFor="confirm">
        <input id="confirm" name="confirm" type="password" required minLength={10} maxLength={72} autoComplete="new-password" className="input" />
      </Field>
      {state?.error && <Alert>{state.error}</Alert>}
      {state?.ok && <Alert tone="mint">{state.ok}</Alert>}
      <Button type="submit" block disabled={pending}>
        {pending ? "更新中…" : "更新密碼"}
      </Button>
    </form>
  );
}
