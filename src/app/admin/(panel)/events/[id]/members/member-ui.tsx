"use client";

import { useActionState, useRef } from "react";
import type { MemberRole } from "@/db/schema";
import { Alert, Button, Field } from "@/components/ui";
import type { FormState } from "@/app/admin/actions";
import type { LinkState } from "@/app/admin/member-actions";
import { ROLE_EMOJI, ROLE_LABEL } from "@/lib/roles";
import CopyButton from "../copy-button";

/** 產生的一次性連結：只在這次回應中顯示，離開頁面就看不到 */
export function LinkBox({ link }: { link: string }) {
  return (
    <div className="space-y-2 rounded-2xl border-2 border-ink bg-mint-soft p-3">
      <p className="text-sm font-black">🔗 一次性連結（72 小時內有效，使用一次即失效）</p>
      <input readOnly value={link} className="input !min-h-10 font-display text-xs" onFocus={(e) => e.currentTarget.select()} aria-label="一次性連結" />
      <div className="flex flex-wrap items-center gap-2">
        <CopyButton text={link} label="複製連結" />
        <span className="text-xs font-semibold text-ink-soft">請用 LINE 或 Email 私訊給本人；離開此頁後無法再次查看</span>
      </div>
    </div>
  );
}

export function InviteForm({ action, roles }: { action: (s: LinkState, f: FormData) => Promise<LinkState>; roles: MemberRole[] }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <div className="space-y-3">
      <form action={formAction} className="space-y-3" key={state?.ok}>
        <Field label="Email" htmlFor="invite-email" hint="已有帳號會直接加入；沒有帳號會產生邀請連結">
          <input id="invite-email" name="email" type="email" required maxLength={200} autoComplete="off" className="input" placeholder="name@example.com" />
        </Field>
        <fieldset>
          <legend className="mb-2 text-[15px] font-extrabold">角色</legend>
          <div className="grid grid-cols-2 gap-2">
            {roles.map((r, i) => (
              <label
                key={r}
                className="flex cursor-pointer items-center gap-2 rounded-2xl border-2 border-ink/20 bg-white px-3 py-2 font-bold has-[:checked]:border-ink has-[:checked]:bg-yellow has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-sky"
              >
                <input type="radio" name="role" value={r} defaultChecked={i === roles.length - 1} className="sr-only" />
                <span aria-hidden>{ROLE_EMOJI[r]}</span>
                {ROLE_LABEL[r]}
              </label>
            ))}
          </div>
        </fieldset>
        {state?.error && <Alert>{state.error}</Alert>}
        <Button type="submit" block disabled={pending}>
          {pending ? "處理中…" : "加入／邀請"}
        </Button>
      </form>
      {state?.ok && <Alert tone="mint">{state.ok}</Alert>}
      {state?.link && <LinkBox link={state.link} />}
    </div>
  );
}

export function RoleSelect({
  action,
  role,
  roles,
  label,
}: {
  action: (s: FormState, f: FormData) => Promise<FormState>;
  role: MemberRole;
  roles: MemberRole[];
  label: string;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const ref = useRef<HTMLFormElement>(null);
  return (
    <form ref={ref} action={formAction} className="flex flex-col items-end gap-1">
      <select
        name="role"
        defaultValue={role}
        key={role}
        disabled={pending}
        aria-label={label}
        className="input !min-h-10 !w-auto !py-1 !pr-8 text-sm font-bold"
        onChange={() => ref.current?.requestSubmit()}
      >
        {roles.map((r) => (
          <option key={r} value={r}>
            {ROLE_EMOJI[r]} {ROLE_LABEL[r]}
          </option>
        ))}
      </select>
      {state?.error && (
        <span role="alert" className="rounded-lg bg-pink-soft px-2 py-0.5 text-xs font-bold">
          {state.error}
        </span>
      )}
    </form>
  );
}

/** 需要確認的按鈕（移除成員、取消邀請、停用帳號） */
export function ConfirmButton({ action, label, confirm, tone = "white" }: { action: (s: FormState) => Promise<FormState>; label: string; confirm: string; tone?: "white" | "pink" }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form
      action={formAction}
      className="flex flex-col items-end gap-1"
      onSubmit={(e) => {
        if (!window.confirm(confirm)) e.preventDefault();
      }}
    >
      <Button type="submit" tone={tone} size="sm" disabled={pending} className="!min-h-9 !px-3">
        {pending ? "…" : label}
      </Button>
      {state?.error && (
        <span role="alert" className="rounded-lg bg-pink-soft px-2 py-0.5 text-xs font-bold">
          {state.error}
        </span>
      )}
    </form>
  );
}
