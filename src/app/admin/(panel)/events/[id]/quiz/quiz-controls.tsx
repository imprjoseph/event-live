"use client";

import { useState, useTransition } from "react";
import { Alert, cx } from "@/components/ui";
import type { FormState } from "@/app/admin/actions";
import { closeQuestionAction, openQuestionAction, revealQuestionAction, showLeaderboardAction, showQuestionAction } from "@/app/admin/quiz-actions";

type Status = "draft" | "ready" | "open" | "closed" | "revealed";

function useRun() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<FormState>(undefined);
  const run = (fn: () => Promise<FormState>) =>
    start(async () => {
      setMsg(undefined);
      setMsg(await fn());
    });
  return { pending, msg, run };
}

/** 主持人操作：出題 → 截止 → 公布答案；可隨時切回大螢幕 */
export default function QuizControls({
  eventId,
  questionId,
  status,
  onScreen,
  seconds,
}: {
  eventId: string;
  questionId: string;
  status: Status;
  onScreen: boolean;
  seconds: number;
}) {
  const [show, setShow] = useState(true);
  const { pending, msg, run } = useRun();

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {status === "draft" && (
          <>
            <button type="button" disabled={pending} onClick={() => run(() => openQuestionAction(eventId, questionId, { show }))} className="btn bg-mint text-white">
              ▶️ 出題（{seconds} 秒）
            </button>
            <label className="flex items-center gap-2 text-sm font-bold">
              <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} className="h-4 w-4 accent-pink" />
              同時上大螢幕
            </label>
          </>
        )}
        {(status === "open" || status === "ready") && (
          <button
            type="button"
            disabled={pending}
            onClick={() => confirm("確定提前截止作答？") && run(() => closeQuestionAction(eventId, questionId))}
            className="btn bg-pink text-white"
          >
            ⏹ 提前截止
          </button>
        )}
        {(status === "open" || status === "ready" || status === "closed") && (
          <button
            type="button"
            disabled={pending}
            onClick={() => (status === "closed" || confirm("還在作答中，確定直接公布答案？")) && run(() => revealQuestionAction(eventId, questionId))}
            className="btn bg-yellow"
          >
            ✅ 公布答案
          </button>
        )}
        {status !== "draft" && (
          <button
            type="button"
            disabled={pending || onScreen}
            onClick={() => run(() => showQuestionAction(eventId, questionId))}
            className={cx("btn", onScreen ? "bg-ink text-white" : "bg-white")}
          >
            {onScreen ? "📺 大螢幕顯示中" : "📺 上大螢幕"}
          </button>
        )}
      </div>
      {msg?.error && <Alert>{msg.error}</Alert>}
      {msg?.ok && <p className="text-sm font-bold text-mint">✓ {msg.ok}</p>}
    </div>
  );
}

export function LeaderboardButton({ eventId, onScreen }: { eventId: string; onScreen: boolean }) {
  const { pending, msg, run } = useRun();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        disabled={pending || onScreen}
        onClick={() => run(() => showLeaderboardAction(eventId))}
        className={cx("btn", onScreen ? "bg-ink text-white" : "bg-yellow")}
      >
        {onScreen ? "🏆 排行榜顯示中" : "🏆 排行榜上大螢幕"}
      </button>
      {msg?.error && <Alert>{msg.error}</Alert>}
    </div>
  );
}
