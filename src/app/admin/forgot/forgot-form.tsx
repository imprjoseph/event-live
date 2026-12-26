"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Alert, Button, Field } from "@/components/ui";
import { forgotPasswordAction } from "../member-actions";

export default function ForgotForm() {
  const [state, action, pending] = useActionState(forgotPasswordAction, undefined);
  // 送出失敗時 React 會清空表單，保留已輸入的 Email
  const [email, setEmail] = useState("");

  if (state?.ok)
    return (
      <div className="text-center" role="status">
        <p className="text-5xl" aria-hidden>
          📮
        </p>
        <h1 className="mt-3 text-2xl font-black">請查看信箱</h1>
        <p className="mt-2 font-semibold text-ink-soft">
          如果 <span className="break-all font-black text-ink">{state.ok}</span> 有後台帳號，幾分鐘內會收到重設密碼信。連結 60 分鐘內有效，只能使用一次。
        </p>
        <p className="mt-3 text-sm font-semibold text-ink-soft">沒收到？請檢查垃圾郵件匣，並確認這是你的登入 Email。</p>
        <Link href="/admin/login" className="btn mt-5 bg-white">
          回登入頁
        </Link>
      </div>
    );

  return (
    <>
      <h1 className="text-2xl font-black">
        忘記<span className="highlight">密碼</span>
      </h1>
      <p className="mt-1 text-sm font-semibold text-ink-soft">輸入登入用的 Email，我們會寄一個設定新密碼的連結給你。</p>
      <form action={action} className="mt-5 space-y-4">
        <Field label="Email" htmlFor="email">
          <input id="email" name="email" type="email" autoComplete="username" required maxLength={200} className="input" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        {state?.error && <Alert>{state.error}</Alert>}
        <Button type="submit" block disabled={pending}>
          {pending ? "處理中…" : "寄送重設連結"}
        </Button>
        <p className="text-center">
          <Link href="/admin/login" className="inline-block px-3 py-2 text-sm font-bold text-ink-soft underline hover:text-ink">
            回登入頁
          </Link>
        </p>
      </form>
    </>
  );
}
