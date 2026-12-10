import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, MODE_LABEL, cx } from "@/components/ui";
import { getEventRole, requireAdminPage, roleAtLeast } from "@/lib/auth";
import { quizLines } from "@/lib/quiz-options";
import { getEventById, getState } from "@/server/events";
import { QUIZ_KIND_LABEL, getBoard, listQuestions, questionStats, quizStatus } from "@/server/quiz";
import {
  createQuestionAction,
  deleteQuestionAction,
  importQuestionsAction,
  moveQuestionAction,
  resetAllQuizAction,
  resetQuestionAction,
  updateQuestionAction,
} from "@/app/admin/quiz-actions";
import { AutoRefresh, ConfirmSubmit } from "../booths/client-bits";
import QuizControls, { LeaderboardButton } from "./quiz-controls";
import QuizForm from "./quiz-form";
import QuizImport from "./quiz-import";

export const metadata: Metadata = { title: "搶答問答" };

const STATUS = {
  draft: { t: "準備中", c: "bg-white" },
  ready: { t: "⏳ 預備倒數", c: "bg-yellow" },
  open: { t: "● 作答中", c: "bg-mint text-white" },
  closed: { t: "時間到", c: "bg-pink text-white" },
  revealed: { t: "已公布", c: "bg-ink text-white" },
} as const;

const MEDAL = ["🥇", "🥈", "🥉"];

export default async function QuizPage({ params }: PageProps<"/admin/events/[id]/quiz">) {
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
  if (!event.modules.quiz) {
    return (
      <div className="space-y-6">
        {back}
        <div className="sticker p-8 text-center">
          <p className="text-5xl">🧠</p>
          <h1 className="mt-3 text-2xl font-black">此活動未開啟「搶答問答」</h1>
          <p className="mt-2 font-semibold text-ink-soft">請到活動設定的「活動模組」勾選後再回來。</p>
        </div>
      </div>
    );
  }

  const [list, state, board] = await Promise.all([listQuestions(event.id), getState(event.id), getBoard(event.id)]);
  const stats = await questionStats(list.map((q) => q.id));
  const onScreen = state.scene.type === "quiz" ? state.scene.questionId : null;
  const anyOpen = list.some((q) => quizStatus(q) === "open" || quizStatus(q) === "ready");
  const totalAnswers = [...stats.values()].reduce((a, s) => a + s.total, 0);

  return (
    <div className="space-y-8">
      <AutoRefresh seconds={anyOpen ? 2 : 15} />
      <div>
        {back}
        <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
          <div>
            <Badge tone="white">{MODE_LABEL[event.mode]}</Badge>
            <h1 className="mt-2 text-3xl font-black">
              🧠 搶答<span className="highlight">問答</span>
            </h1>
            <p className="mt-1 font-semibold text-ink-soft">{event.name}</p>
          </div>
          {canHost && <LeaderboardButton eventId={event.id} onScreen={state.scene.type === "leaderboard"} />}
        </div>
        <p className="mt-3 rounded-2xl bg-grape-soft px-4 py-3 text-sm font-bold">
          流程：按「出題」→ 大螢幕顯示題目與倒數，來賓用手機作答 → 時間到 → 「公布答案」：大螢幕揭曉正解與最快答對的人，手機顯示對錯與得分 →
          全部題目結束後按「排行榜上大螢幕」。答對越快分數越高；正解在公布前不會傳到任何手機。
        </p>
      </div>

      <section className="sticker space-y-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-black">
            🏆 排行榜 <span className="ml-1 text-sm font-bold text-ink-soft">已公布 {board.revealed} 題・{board.rows.length} 人上榜</span>
          </h2>
          <div className="flex flex-wrap items-center gap-3 text-sm font-bold">
            {board.rows.length > 0 && (
              <a href={`/api/admin/events/${event.id}/quiz.csv`} className="btn bg-mint !min-h-10 text-white">
                ⬇️ 排行榜 CSV
              </a>
            )}
            {canEdit && totalAnswers > 0 && (
              <form action={resetAllQuizAction.bind(null, event.id)}>
                <ConfirmSubmit message={`確定清除全部 ${totalAnswers} 筆作答與成績，所有題目回到準備中？清除後無法復原。`} className="text-pink underline">
                  🧹 清除全部成績
                </ConfirmSubmit>
              </form>
            )}
          </div>
        </div>
        {board.rows.length === 0 ? (
          <p className="font-semibold text-ink-soft">公布第一題答案後，這裡會出現排名。</p>
        ) : (
          <ol className="grid gap-2 sm:grid-cols-2">
            {board.rows.slice(0, 20).map((r) => (
              <li key={r.id} className="flex items-center gap-3 rounded-2xl border-2 border-ink bg-white px-3 py-2 font-bold">
                <span className="w-8 text-center text-lg">{MEDAL[r.rank - 1] ?? r.rank}</span>
                <span className="text-2xl" aria-hidden>
                  {r.avatar}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {r.name}
                  {r.seq && <span className="ml-1 text-xs text-ink-soft">#{r.seq}</span>}
                </span>
                <span className="text-sm text-ink-soft">答對 {r.correct}</span>
                <span className="font-display text-xl">{r.score.toLocaleString("zh-TW")}</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      {canEdit && (
        <details className="sticker p-6" open={list.length === 0}>
          <summary className="cursor-pointer text-xl font-black">＋ 新增題目</summary>
          <div className="mt-5">
            <QuizForm action={createQuestionAction.bind(null, event.id)} submitLabel="新增題目" resetOnSuccess defaults={{ sort: list.length }} />
          </div>
        </details>
      )}

      {canEdit && (
        <details className="sticker p-6">
          <summary className="cursor-pointer text-xl font-black">
            📋 批次匯入題目 <span className="ml-1 text-sm font-bold text-ink-soft">從 Excel／Google 試算表貼上或上傳 CSV</span>
          </summary>
          <div className="mt-5">
            <QuizImport action={importQuestionsAction.bind(null, event.id)} />
          </div>
        </details>
      )}

      {list.length === 0 ? (
        <p className="sticker p-10 text-center font-bold text-ink-soft">還沒有題目</p>
      ) : (
        <ol className="space-y-5">
          {list.map((q, i) => {
            const status = quizStatus(q);
            const s = stats.get(q.id) ?? { total: 0, correct: 0 };
            return (
              <li key={q.id} className={cx("sticker space-y-4 p-6", onScreen === q.id && "ring-4 ring-pink")}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
                      <span className="rounded-full border-2 border-ink bg-grape px-2 py-0.5 text-white">Q{i + 1}</span>
                      <span className={cx("rounded-full border-2 border-ink px-2 py-0.5", STATUS[status].c)}>{STATUS[status].t}</span>
                      <span className="rounded-full border-2 border-ink bg-cream px-2 py-0.5">{QUIZ_KIND_LABEL[q.kind]}</span>
                      <span className="text-ink-soft">
                        {q.timeLimitSec} 秒・{q.points} 分{q.speedBonus ? "・速度加成" : ""}
                      </span>
                    </div>
                    <h2 className="mt-2 text-2xl font-black">{q.prompt}</h2>
                  </div>
                  <p className="text-right">
                    <span className="font-display text-4xl font-bold">{s.total}</span>
                    <span className="ml-1 font-bold text-ink-soft">人作答</span>
                    {s.total > 0 && <span className="block text-sm font-bold text-ink-soft">答對 {s.correct} 人（{Math.round((s.correct / s.total) * 100)}%）</span>}
                  </p>
                </div>

                <ul className="grid gap-2 sm:grid-cols-2">
                  {q.options.map((o, k) => {
                    const right = q.correct.includes(o.id);
                    return (
                      <li
                        key={o.id}
                        className={cx("flex items-center gap-2 rounded-2xl border-2 px-3 py-2 font-bold", right ? "border-mint bg-mint-soft" : "border-ink/20 bg-white")}
                      >
                        <span className="font-display text-ink-soft">{String.fromCharCode(65 + k)}</span>
                        <span className="flex-1">{o.label}</span>
                        {right && <span className="text-sm text-mint">✓ 正解</span>}
                      </li>
                    );
                  })}
                </ul>

                {canHost && <QuizControls eventId={event.id} questionId={q.id} status={status} onScreen={onScreen === q.id} seconds={q.timeLimitSec} />}

                {canEdit && (
                  <div className="flex flex-wrap items-center gap-4 border-t-2 border-dashed border-ink/15 pt-3 text-sm font-bold">
                    {status !== "open" && status !== "ready" && (
                      <details className="w-full">
                        <summary className="cursor-pointer text-ink-soft hover:text-ink">✏️ 編輯題目</summary>
                        <div className="mt-4">
                          <QuizForm
                            action={updateQuestionAction.bind(null, event.id, q.id)}
                            submitLabel="儲存"
                            locked={s.total > 0}
                            defaults={{
                              prompt: q.prompt,
                              kind: q.kind,
                              options: q.kind === "truefalse" ? "" : quizLines(q.options, q.correct),
                              tf: q.correct[0] === "f" ? "f" : "t",
                              timeLimitSec: q.timeLimitSec,
                              points: q.points,
                              speedBonus: q.speedBonus,
                              sort: q.sort,
                            }}
                          />
                        </div>
                      </details>
                    )}
                    <form action={moveQuestionAction.bind(null, event.id, q.id, -1)}>
                      <button disabled={i === 0} className="text-ink-soft hover:text-ink disabled:opacity-30">
                        ↑ 上移
                      </button>
                    </form>
                    <form action={moveQuestionAction.bind(null, event.id, q.id, 1)}>
                      <button disabled={i === list.length - 1} className="text-ink-soft hover:text-ink disabled:opacity-30">
                        ↓ 下移
                      </button>
                    </form>
                    {(s.total > 0 || status !== "draft") && (
                      <form action={resetQuestionAction.bind(null, event.id, q.id)}>
                        <ConfirmSubmit message={`確定清除 Q${i + 1} 的 ${s.total} 筆作答並回到準備中？分數會從排行榜扣除，無法復原。`} className="text-ink-soft underline hover:text-ink">
                          🧹 清除作答
                        </ConfirmSubmit>
                      </form>
                    )}
                    <form action={deleteQuestionAction.bind(null, event.id, q.id)} className="ml-auto">
                      <ConfirmSubmit message={`確定刪除 Q${i + 1}？作答與分數會一併刪除，無法復原。`} className="text-pink underline">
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
