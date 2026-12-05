import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, MODE_LABEL, cx } from "@/components/ui";
import { getEventRole, requireAdminPage, roleAtLeast } from "@/lib/auth";
import { optionLines } from "@/lib/poll-options";
import { getEventById, getState } from "@/server/events";
import { CHART_LABEL, KIND_LABEL, RATING_MAX, RESULT_LABEL, getTally, listPolls, pollStatus, type PollWithOptions, type Tally } from "@/server/polls";
import { createPollAction, deletePollAction, movePollAction, resetPollAction, updatePollAction } from "@/app/admin/poll-actions";
import { AutoRefresh, ConfirmSubmit } from "../booths/client-bits";
import PollControls from "./poll-controls";
import PollForm from "./poll-form";

export const metadata: Metadata = { title: "即時投票" };

const STATUS = {
  draft: { t: "準備中", c: "bg-white" },
  open: { t: "● 投票中", c: "bg-mint text-white" },
  closed: { t: "已截止", c: "bg-ink text-white" },
} as const;

const timeFmt = new Intl.DateTimeFormat("zh-TW", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Asia/Taipei", hour12: false });

export default async function PollsPage({ params }: PageProps<"/admin/events/[id]/polls">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = await requireAdminPage();
  const role = await getEventRole(admin, id);
  const event = role ? await getEventById(id) : null;
  if (!event) notFound();
  const canEdit = roleAtLeast(role, "admin");
  const canHost = roleAtLeast(role, "host");

  const back = (
    <Link href={`/admin/events/${event.id}`} className="font-bold text-ink-soft hover:text-ink">
      ← 回活動控制台
    </Link>
  );
  if (!event.modules.poll) {
    return (
      <div className="space-y-6">
        {back}
        <div className="sticker p-8 text-center">
          <p className="text-5xl">🗳️</p>
          <h1 className="mt-3 text-2xl font-black">此活動未開啟「投票」</h1>
          <p className="mt-2 font-semibold text-ink-soft">請到活動設定的「活動模組」勾選後再回來。</p>
        </div>
      </div>
    );
  }

  const [list, state] = await Promise.all([listPolls(event.id), getState(event.id)]);
  const tallies = await Promise.all(list.map((p) => getTally(p)));
  const onScreen = state.scene.type === "poll" ? state.scene.pollId : null;
  const anyOpen = list.some((p) => pollStatus(p) === "open");

  return (
    <div className="space-y-8">
      <AutoRefresh seconds={anyOpen ? 3 : 15} />
      <div>
        {back}
        <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
          <div>
            <Badge tone="white">{MODE_LABEL[event.mode]}</Badge>
            <h1 className="mt-2 text-3xl font-black">
              🗳️ 即時<span className="highlight">投票</span>
            </h1>
            <p className="mt-1 font-semibold text-ink-soft">{event.name}</p>
          </div>
          {list.length > 0 && (
            <a href={`/api/admin/events/${event.id}/polls.csv`} className="btn bg-mint text-white">
              ⬇️ 投票結果 CSV
            </a>
          )}
        </div>
        <p className="mt-3 rounded-2xl bg-sky-soft px-4 py-3 text-sm font-bold">
          流程：按「開始投票」→ 大螢幕顯示題目與掃碼 QR → 來賓用手機投票，票數即時跳動 → 「截止投票」。手機首頁的「即時投票」也能進入。
        </p>
      </div>

      {canEdit && (
        <details className="sticker p-6" open={list.length === 0}>
          <summary className="cursor-pointer text-xl font-black">＋ 新增投票題目</summary>
          <div className="mt-5">
            <PollForm action={createPollAction.bind(null, event.id)} submitLabel="新增題目" resetOnSuccess defaults={{ sort: list.length }} />
          </div>
        </details>
      )}

      {list.length === 0 ? (
        <p className="sticker p-10 text-center font-bold text-ink-soft">還沒有投票題目</p>
      ) : (
        <ol className="space-y-5">
          {list.map((p, i) => {
            const status = pollStatus(p);
            return (
              <li key={p.id} className={cx("sticker space-y-4 p-6", onScreen === p.id && "ring-4 ring-pink")}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
                      <span className={cx("rounded-full border-2 border-ink px-2 py-0.5", STATUS[status].c)}>{STATUS[status].t}</span>
                      <span className="rounded-full border-2 border-ink bg-cream px-2 py-0.5">{KIND_LABEL[p.kind]}</span>
                      <span className="text-ink-soft">
                        {RESULT_LABEL[p.resultMode]}・{p.kind === "rating" ? "評分" : CHART_LABEL[p.chart]}
                        {p.allowChange ? "・可改票" : ""}
                        {p.kind === "multi" ? `・最多選 ${p.maxChoices}` : ""}
                      </span>
                    </div>
                    <h2 className="mt-2 text-2xl font-black">{p.title}</h2>
                    {p.openedAt && (
                      <p className="mt-1 text-sm font-semibold text-ink-soft">
                        開始 {timeFmt.format(p.openedAt)}
                        {p.closesAt ? `・${status === "open" ? "預計" : ""}截止 ${timeFmt.format(p.closesAt)}` : ""}
                      </p>
                    )}
                  </div>
                  <p className="text-right">
                    <span className="font-display text-4xl font-bold">{tallies[i].total}</span>
                    <span className="ml-1 font-bold text-ink-soft">人投票</span>
                  </p>
                </div>

                <Results poll={p} tally={tallies[i]} />

                {canHost && (
                  <PollControls
                    eventId={event.id}
                    pollId={p.id}
                    status={status}
                    onScreen={onScreen === p.id}
                    hiddenResults={p.resultMode !== "live"}
                  />
                )}

                {canEdit && (
                  <div className="flex flex-wrap items-center gap-4 border-t-2 border-dashed border-ink/15 pt-3 text-sm font-bold">
                    <details className="w-full">
                      <summary className="cursor-pointer text-ink-soft hover:text-ink">✏️ 編輯題目</summary>
                      <div className="mt-4">
                        <PollForm
                          action={updatePollAction.bind(null, event.id, p.id)}
                          submitLabel="儲存"
                          locked={tallies[i].total > 0}
                          defaults={{
                            title: p.title,
                            kind: p.kind,
                            options: optionLines(p.options),
                            maxChoices: p.maxChoices,
                            allowChange: p.allowChange,
                            resultMode: p.resultMode,
                            chart: p.chart,
                            sort: p.sort,
                          }}
                        />
                      </div>
                    </details>
                    <form action={movePollAction.bind(null, event.id, p.id, -1)}>
                      <button disabled={i === 0} className="text-ink-soft hover:text-ink disabled:opacity-30">
                        ↑ 上移
                      </button>
                    </form>
                    <form action={movePollAction.bind(null, event.id, p.id, 1)}>
                      <button disabled={i === list.length - 1} className="text-ink-soft hover:text-ink disabled:opacity-30">
                        ↓ 下移
                      </button>
                    </form>
                    {tallies[i].total > 0 && (
                      <form action={resetPollAction.bind(null, event.id, p.id)}>
                        <ConfirmSubmit
                          message={`確定清除「${p.title}」的 ${tallies[i].total} 票並回到準備中？清除後無法復原。`}
                          className="text-ink-soft underline hover:text-ink"
                        >
                          🧹 清除票數
                        </ConfirmSubmit>
                      </form>
                    )}
                    <form action={deletePollAction.bind(null, event.id, p.id)} className="ml-auto">
                      <ConfirmSubmit message={`確定刪除「${p.title}」？票數會一併刪除，無法復原。`} className="text-pink underline">
                        刪除
                      </ConfirmSubmit>
                    </form>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

function Results({ poll, tally }: { poll: PollWithOptions; tally: Tally }) {
  if (poll.kind === "rating") {
    const max = Math.max(1, ...tally.ratings);
    return (
      <div className="grid items-center gap-4 sm:grid-cols-[160px_1fr]">
        <p className="text-center">
          <span className="font-display text-5xl font-bold">{tally.avg ?? "—"}</span>
          <span className="block text-sm font-bold text-ink-soft">平均分數</span>
        </p>
        <div className="space-y-1.5">
          {Array.from({ length: RATING_MAX }, (_, k) => RATING_MAX - k).map((s) => (
            <Bar key={s} label={`${s} ⭐`} n={tally.ratings[s - 1] ?? 0} pct={((tally.ratings[s - 1] ?? 0) / max) * 100} shown={`${tally.ratings[s - 1] ?? 0}`} />
          ))}
        </div>
      </div>
    );
  }
  const denom = Math.max(1, tally.total);
  return (
    <div className="space-y-1.5">
      {poll.options.map((o) => {
        const n = tally.counts[o.id] ?? 0;
        const pct = Math.round((n / denom) * 100);
        return <Bar key={o.id} label={`${o.emoji ?? ""} ${o.label}`} n={n} pct={pct} shown={`${n} 票・${pct}%`} />;
      })}
    </div>
  );
}

function Bar({ label, n, pct, shown }: { label: string; n: number; pct: number; shown: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,200px)_1fr_110px] items-center gap-3 text-sm font-bold">
      <span className="truncate">{label}</span>
      <span className="h-4 overflow-hidden rounded-full border-2 border-ink bg-white">
        <span className={cx("block h-full", n ? "bg-sky" : "")} style={{ width: `${pct}%` }} />
      </span>
      <span className="text-right tabular-nums">{shown}</span>
    </div>
  );
}
