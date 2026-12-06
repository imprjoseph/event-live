"use client";

import { useActionState, useState } from "react";
import { Alert, Button, Field } from "@/components/ui";
import { acceptLinkAction } from "@/app/admin/member-actions";

export default function AcceptForm({ token, mode, email }: { token: string; mode: "invite" | "reset"; email: string }) {
  const [state, action, pending] = useActionState(acceptLinkAction.bind(null, token), undefined);
  // 送出失敗時 React 會清空表單；名字保留下來，只需重打密碼
  const [name, setName] = useState("");
  return (
    <form action={action} className="mt-5 space-y-4">
      {/* 讓密碼管理工具記住正確的帳號 */}
      <input type="email" name="username" value={email} autoComplete="username" readOnly hidden />
      {mode === "invite" && (
        <Field label="你的名字" htmlFor="name" hint="會顯示在後台與操作紀錄中">
          <input id="name" name="name" required maxLength={30} autoComplete="name" className="input" placeholder="例如：王小美" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      )}
      <Field label={mode === "reset" ? "新密碼" : "設定密碼"} htmlFor="password" hint="至少 10 個字元">
        <input id="password" name="password" type="password" required minLength={10} maxLength={72} autoComplete="new-password" className="input" />
      </Field>
      <Field label="再輸入一次" htmlFor="confirm">
        <input id="confirm" name="confirm" type="password" required minLength={10} maxLength={72} autoComplete="new-password" className="input" />
      </Field>
      {state?.error && <Alert>{state.error}</Alert>}
      <Button type="submit" block disabled={pending}>
        {pending ? "處理中…" : mode === "reset" ? "更新密碼並登入" : "建立帳號並加入"}
      </Button>
    </form>
  );
}
