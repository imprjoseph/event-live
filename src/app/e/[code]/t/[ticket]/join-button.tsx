"use client";

import { E } from "@/components/icons";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button } from "@/components/ui";
import { api, saveToken } from "@/lib/client-fetch";

/** 用報名資料在這支手機登入活動（免填簽到表單），之後可參加投票、抽獎等互動 */
export default function JoinButton({ code, ticket, next }: { code: string; ticket: string; next: "home" | "onsite" }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      {error && <Alert>{error}</Alert>}
      <Button
        type="button"
        block
        size="lg"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const r = await api<{ token: string }>(`/api/e/${code}/ticket`, { method: "POST", code, body: JSON.stringify({ ticket }) });
          if (r.ok) {
            saveToken(code, r.data.token);
            router.replace(`/e/${code}/${next}`);
            return;
          }
          setBusy(false);
          setError(r.error.message);
        }}
      >
        {busy ? "登入中…" : <><E i="phone">📱</E> 用這支手機參加活動互動</>}
      </Button>
      <p className="text-center text-xs font-semibold text-ink-soft">不用再填資料，直接使用報名時的資訊</p>
    </div>
  );
}
