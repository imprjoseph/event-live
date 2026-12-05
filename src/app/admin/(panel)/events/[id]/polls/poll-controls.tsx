"use client";

import { useState, useTransition } from "react";
import { Alert, cx } from "@/components/ui";
import type { FormState } from "@/app/admin/actions";
import { closePollAction, openPollAction, revealPollAction, showPollAction } from "@/app/admin/poll-actions";

const TIMERS = [
  { v: 0, t: "不限時" },
  { v: 15, t: "15 秒" },
  { v: 30, t: "30 秒" },
  { v: 60, t: "1 分鐘" },
  { v: 120, t: "2 分鐘" },
  { v: 300, t: "5 分鐘" },
];

/** 主持人操作：開始（可倒數）、截止、上大螢幕、公布結果 */
export default function PollControls({
  eventId,
  pollId,
  status,
  onScreen,
  hiddenResults,
}: {
  eventId: string;
  pollId: string;
  status: "draft" | "open" | "closed";
  onScreen: boolean;
  hiddenResults: boolean;
}) {
  const [seconds, setSeconds] = useState(0);
  const [show, setShow] = useState(true);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<FormState>(undefined);
  const run = (fn: () => Promise<FormState>) =>
    start(async () => {
      setMsg(undefined);
      setMsg(await fn());
    });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {status !== "open" ? (
          <>
            <select
              aria-label="投票時間"
              value={seconds}
              onChange={(e) => setSeconds(Number(e.target.value))}
              className="input !min-h-11 !w-auto !py-1.5"
            >
              {TIMERS.map((t) => (
                <option key={t.v} value={t.v}>
                  ⏱ {t.t}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-2 text-sm font-bold">
              <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} className="h-4 w-4 accent-pink" />
              同時上大螢幕
            </label>
            <button type="button" disabled={pending} onClick={() => run(() => openPollAction(eventId, pollId, { seconds, show }))} className="btn bg-mint text-white">
              {status === "closed" ? "🔁 重新開放" : "▶️ 開始投票"}
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={pending}
            onClick={() => confirm("確定截止投票？") && run(() => closePollAction(eventId, pollId))}
            className="btn bg-pink text-white"
          >
            ⏹ 截止投票
          </button>
        )}
        <button
          type="button"
          disabled={pending || onScreen}
          onClick={() => run(() => showPollAction(eventId, pollId))}
          className={cx("btn", onScreen ? "bg-ink text-white" : "bg-white")}
        >
          {onScreen ? "📺 大螢幕顯示中" : "📺 上大螢幕"}
        </button>
        {hiddenResults && status !== "draft" && (
          <button
            type="button"
            disabled={pending}
            onClick={() => confirm("公布後大螢幕與手機會立即顯示票數，確定？") && run(() => revealPollAction(eventId, pollId))}
            className="btn bg-yellow"
          >
            📣 公布結果
          </button>
        )}
      </div>
      {msg?.error && <Alert>{msg.error}</Alert>}
      {msg?.ok && <p className="text-sm font-bold text-mint">✓ {msg.ok}</p>}
    </div>
  );
}
