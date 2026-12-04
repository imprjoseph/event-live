"use client";

import { useActionState } from "react";
import { Alert, Button, Field } from "@/components/ui";
import { loginAction } from "../actions";

export default function LoginForm() {
  const [state, action, pending] = useActionState(loginAction, undefined);
  return (
    <form action={action} className="mt-5 space-y-4">
      <Field label="Email" htmlFor="email">
        <input id="email" name="email" type="email" autoComplete="username" required className="input" />
      </Field>
      <Field label="密碼" htmlFor="password">
        <input id="password" name="password" type="password" autoComplete="current-password" required className="input" />
      </Field>
      {state?.error && <Alert>{state.error}</Alert>}
      <Button type="submit" block disabled={pending}>
        {pending ? "登入中…" : "登入"}
      </Button>
    </form>
  );
}
