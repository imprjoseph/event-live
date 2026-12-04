"use client";

import { useActionState, useState, useTransition } from "react";
import { Alert, Avatar, Badge, Button, cx } from "@/components/ui";
import { avatarBg } from "@/lib/avatars";
import { promoteAction, revokeAction, runDrawAction, showPrizeAction, type DrawState } from "@/app/admin/draw-actions";

export type PanelResult = {
  id: string;
  name: string;
  avatar: string;
  idText: string;
  status: "won" | "backup" | "revoked";
  claimed: boolean;
  revokeReason: string | null;
  promoted: boolean;
};

export default function DrawPanel({
  eventId,
  prizeId,
  remaining,
  poolSize,
  onScreen,
  results,
}: {
  eventId: string;
  prizeId: string;
  remaining: number;
  poolSize: number;
  onScreen: boolean;
  results: PanelResult[];
}) {
  const [state, action, drawing] = useActionState<DrawState, FormData>(runDrawAction.bind(null, eventId, prizeId), undefined);
  const [msg, setMsg] = useState<{ tone: "pink" | "mint"; text: string } | null>(null);
  const [pending, start] = useTransition();

  const run = (fn: () => Promise<{ error?: string; ok?: string } | undefined>) =>
    start(async () => {
      const r = await fn();
      setMsg(r?.error ? { tone: "pink", text: r.error } : r?.ok ? { tone: "mint", text: r.ok } : null);
    });

  const won = results.filter((r) => r.status === "won");
  const backups = results.filter((r) => r.status === "backup");
  const revoked = results.filter((r) => r.status === "revoked");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-3xl border-[2.5px] border-dashed border-ink/30 bg-cream p-4">
        <button
          type="button"
          disabled={pending}
          onClick={() => run(() => showPrizeAction(eventId, prizeId))}
          className={cx("btn !min-h-11 !px-4 !text-sm", onScreen ? "bg-pink text-white" : "bg-white")}
        >
          {onScreen ? "📺 大螢幕顯示中" : "📺 上大螢幕"}
        </button>
        {remaining > 0 ? (
          <form
            action={action}
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              const n = Number(new FormData(e.currentTarget).get("count"));
              if (!confirm(`確定從 ${poolSize} 位資格者中抽出 ${n} 位？抽出後會立即在大螢幕揭曉。`)) e.preventDefault();
            }}
          >
            <label className="text-sm font-bold">
              抽出
              <input name="count" type="number" min={1} max={remaining} defaultValue={Math.min(remaining, 1)} className="input ml-2 !min-h-11 !w-20 text-center" />
              位
            </label>
            <label className="text-sm font-bold">
              備取
              <input name="backups" type="number" min={0} max={50} defaultValue={0} className="input ml-2 !min-h-11 !w-20 text-center" />
              位
            </label>
            <Button type="submit" disabled={drawing || poolSize === 0}>
              {drawing ? "抽獎中…" : "🎲 開始抽獎"}
            </Button>
          </form>
        ) : (
          <Badge tone="mint">✓ 名額已全部抽出</Badge>
        )}
        <span className="text-sm font-semibold text-ink-soft">目前資格人數 {poolSize}</span>
      </div>

      {state?.error && <Alert>{state.error}</Alert>}
      {state?.ok && <Alert tone="mint">🎉 {state.ok}</Alert>}
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}

      {results.length > 0 && (
        <div className="space-y-3">
          <ResultList title={`得主（${won.length}）`} items={won} eventId={eventId} run={run} pending={pending} />
          {backups.length > 0 && (
            <div>
              <ResultList title={`備取（${backups.length}）`} items={backups} eventId={eventId} run={run} pending={pending} />
              {remaining > 0 && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => promoteAction(eventId, prizeId))}
                  className="btn mt-2 bg-yellow !min-h-10 !px-4 !text-sm"
                >
                  ⬆️ 由第一順位備取遞補
                </button>
              )}
            </div>
          )}
          {revoked.length > 0 && <ResultList title={`已取消（${revoked.length}）`} items={revoked} eventId={eventId} run={run} pending={pending} />}
        </div>
      )}
    </div>
  );
}

function ResultList({
  title,
  items,
  eventId,
  run,
  pending,
}: {
  title: string;
  items: PanelResult[];
  eventId: string;
  run: (fn: () => Promise<{ error?: string; ok?: string } | undefined>) => void;
  pending: boolean;
}) {
  if (items.length === 0) return null;
  return (
    <div>
      <h4 className="mb-2 text-sm font-black text-ink-soft">{title}</h4>
      <ul className="grid gap-2 sm:grid-cols-2">
        {items.map((r) => (
          <li
            key={r.id}
            className={cx(
              "flex items-center gap-3 rounded-2xl border-2 border-ink/15 bg-white px-3 py-2",
              r.status === "revoked" && "opacity-60",
            )}
          >
            <Avatar emoji={r.avatar} bg={avatarBg(r.avatar)} size={36} ring={false} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-bold">
                {r.name}
                {r.idText && <span className="ml-2 text-xs font-semibold text-ink-soft">{r.idText}</span>}
              </p>
              <p className="text-xs font-semibold text-ink-soft">
                {r.status === "revoked"
                  ? `取消：${r.revokeReason ?? ""}`
                  : r.claimed
                    ? "✅ 已領獎"
                    : r.status === "won"
                      ? r.promoted
                        ? "備取遞補・未領獎"
                        : "未領獎"
                      : "備取"}
              </p>
            </div>
            {r.status !== "revoked" && !r.claimed && (
              <button
                type="button"
                disabled={pending}
                className="rounded-full border-2 border-ink/30 px-2 py-0.5 text-xs font-bold hover:border-pink hover:text-pink"
                onClick={() => {
                  const reason = prompt(`取消「${r.name}」的資格，原因？（例如：不在現場）`, "不在現場");
                  if (reason) run(() => revokeAction(eventId, r.id, reason));
                }}
              >
                取消資格
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
