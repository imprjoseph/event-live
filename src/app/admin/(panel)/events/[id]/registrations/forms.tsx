"use client";

import { useActionState } from "react";
import { Alert, Button, Field } from "@/components/ui";
import type { RegState } from "@/app/admin/registration-actions";

function Result({ state }: { state: RegState }) {
  if (!state) return null;
  return (
    <div className="space-y-2">
      {state.error && <Alert>{state.error}</Alert>}
      {state.ok && <Alert tone="mint">{state.ok}</Alert>}
      {state.details && state.details.length > 0 && (
        <ul className="max-h-40 overflow-auto rounded-2xl bg-cream px-4 py-2 text-sm font-semibold text-ink-soft">
          {state.details.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

type Act = (s: RegState, f: FormData) => Promise<RegState>;

export function ImportForm({ action }: { action: Act }) {
  const [state, run, pending] = useActionState(action, undefined);
  return (
    <form action={run} className="space-y-3">
      <input name="file" type="file" accept=".csv,text/csv" required className="input !py-2" />
      <Button type="submit" disabled={pending}>
        {pending ? "匯入中…" : "⬆️ 上傳並匯入"}
      </Button>
      <Result state={state} />
    </form>
  );
}

export function SettingsForm({
  action,
  schedule,
  note,
  requireRoster,
  hasStart,
}: {
  action: Act;
  schedule: string;
  note: string;
  requireRoster: boolean;
  hasStart: boolean;
}) {
  const [state, run, pending] = useActionState(action, undefined);
  return (
    <form action={run} className="space-y-4">
      <Field label="自動寄送時間" htmlFor="schedule" hint={hasStart ? "台灣時間早上 9 點寄出；之後才報名的人請用「立即寄送」補寄" : "需先在活動設定填寫開始時間"}>
        <select id="schedule" name="schedule" className="input" defaultValue={schedule}>
          <option value="off">不自動寄送（手動按「立即寄送」）</option>
          <option value="d1">活動前一天 早上 9:00</option>
          <option value="d2">活動前兩天 早上 9:00</option>
        </select>
      </Field>
      <Field label="附加訊息（選填）" htmlFor="note" hint="例如：交通方式、停車資訊、請攜帶名片">
        <textarea id="note" name="note" rows={3} maxLength={500} className="input" defaultValue={note} />
      </Field>
      <label className="flex items-center gap-2 font-bold">
        <input type="checkbox" name="requireRoster" defaultChecked={requireRoster} className="h-5 w-5 accent-mint" />
        只允許報名名單中的人簽到（比對姓名＋手機）
      </label>
      <Button type="submit" tone="yellow" disabled={pending}>
        {pending ? "儲存中…" : "儲存設定"}
      </Button>
      <Result state={state} />
    </form>
  );
}

export function TestMailForm({ action }: { action: Act }) {
  const [state, run, pending] = useActionState(action, undefined);
  return (
    <form action={run} className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <input name="to" type="email" required placeholder="收件 Email" className="input min-w-0 flex-1" />
        <Button type="submit" tone="white" disabled={pending}>
          {pending ? "寄送中…" : "✉️ 寄測試信"}
        </Button>
      </div>
      <Result state={state} />
    </form>
  );
}

export function SendNowForm({ action, pendingCount }: { action: () => Promise<RegState>; pendingCount: number }) {
  const [state, run, pending] = useActionState(action, undefined);
  return (
    <form
      action={run}
      className="space-y-3"
      onSubmit={(e) => {
        if (!confirm(`確定寄出提醒信給 ${pendingCount} 位尚未寄送的報名者？`)) e.preventDefault();
      }}
    >
      <Button type="submit" disabled={pending || pendingCount === 0}>
        {pending ? "寄送中，請勿關閉頁面…" : `🚀 立即寄送（${pendingCount} 位未寄）`}
      </Button>
      <Result state={state} />
    </form>
  );
}
