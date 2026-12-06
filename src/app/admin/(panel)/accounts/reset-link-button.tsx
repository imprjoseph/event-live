"use client";

import { useActionState } from "react";
import { Alert, Button } from "@/components/ui";
import type { LinkState } from "@/app/admin/member-actions";
import { LinkBox } from "../events/[id]/members/member-ui";

export default function ResetLinkButton({ action }: { action: (s: LinkState) => Promise<LinkState> }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <div className="flex max-w-sm flex-col items-end gap-2">
      <form action={formAction}>
        <Button type="submit" tone="white" size="sm" disabled={pending} className="!min-h-9 !px-3">
          {pending ? "…" : state?.link ? "重新產生" : "重設密碼連結"}
        </Button>
      </form>
      {state?.error && <Alert>{state.error}</Alert>}
      {state?.link && <LinkBox link={state.link} />}
    </div>
  );
}
