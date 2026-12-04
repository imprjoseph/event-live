import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, MODE_LABEL } from "@/components/ui";
import { getEventRole, requireAdminPage, roleAtLeast } from "@/lib/auth";
import { mailStatus } from "@/lib/mailer";
import { fmtSeq } from "@/lib/seq";
import { baseUrl } from "@/lib/url";
import { getEventById } from "@/server/events";
import { type RegFilter, listRegistrations, regStats, ticketPath } from "@/server/registrations";
import {
  deleteRegistrationAction,
  importCsvAction,
  regenerateRegTokenAction,
  resetReminderAction,
  saveReminderSettingsAction,
  sendNowAction,
  sendTestAction,
} from "@/app/admin/registration-actions";
import CopyButton from "../copy-button";
import { ConfirmSubmit } from "../booths/client-bits";
import { appsScript } from "./apps-script";
import { ImportForm, SendNowForm, SettingsForm, TestMailForm } from "./forms";

export const metadata: Metadata = { title: "報名名單與會前提醒" };

const FILTERS: { key: RegFilter; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "absent", label: "未到場" },
  { key: "arrived", label: "已到場" },
  { key: "unsent", label: "提醒未寄" },
  { key: "failed", label: "寄送失敗" },
];
const dateFmt = new Intl.DateTimeFormat("zh-TW", {
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Taipei",
  hour12: false,
});

export default async function RegistrationsPage({ params, searchParams }: PageProps<"/admin/events/[id]/registrations">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = await requireAdminPage();
  const role = await getEventRole(admin, id);
  const event = role ? await getEventById(id) : null;
  if (!event) notFound();
  const back = (
    <Link href={`/admin/events/${event.id}`} className="font-bold text-ink-soft hover:text-ink">
      ← 回活動控制台
    </Link>
  );
  if (!roleAtLeast(role, "admin")) {
    return (
      <div className="space-y-6">
        {back}
        <div className="sticker p-8 text-center font-bold">報名名單含個資，僅限活動管理員以上查看。</div>
      </div>
    );
  }
  if (!event.modules.reg) {
    return (
      <div className="space-y-6">
        {back}
        <div className="sticker p-8 text-center">
          <p className="text-5xl">📝</p>
          <h1 className="mt-3 text-2xl font-black">此活動未開啟「報名名單與會前提醒」</h1>
          <p className="mt-2 font-semibold text-ink-soft">請到活動設定的「活動模組」勾選後再回來。</p>
        </div>
      </div>
    );
  }

  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const filter = (FILTERS.find((f) => f.key === sp.f)?.key ?? "all") as RegFilter;
  const page = Math.max(1, Number(sp.p) || 1);
  const [base, stats, list, accounts] = await Promise.all([
    baseUrl(),
    regStats(event.id),
    listRegistrations(event.id, { q, filter, page }),
    mailStatus(),
  ]);
  const hookUrl = `${base}/api/hooks/registrations/${event.id}`;
  const script = appsScript(hookUrl, event.regToken ?? "");
  const isLocal = /localhost|127\.0\.0\.1/.test(base);
  const pendingMail = Math.max(0, stats.withEmail - stats.sent);
  const qs = (o: Record<string, string | number>) => {
    const u = new URLSearchParams();
    const all = { q, f: filter, p: 1, ...o };
    if (all.q) u.set("q", String(all.q));
    if (all.f !== "all") u.set("f", String(all.f));
    if (Number(all.p) > 1) u.set("p", String(all.p));
    const s = u.toString();
    return s ? `?${s}` : "?";
  };
  const optionalCols = (["org", "title", "email"] as const).filter((k) => event.checkinFields.some((f) => f.key === k) || k === "email");

  return (
    <div className="space-y-8">
      <div>
        {back}
        <div className="mt-3">
          <Badge tone="white">{MODE_LABEL[event.mode]}</Badge>
          <h1 className="mt-2 text-3xl font-black">
            📝 報名名單與<span className="highlight">會前提醒</span>
          </h1>
          <p className="mt-1 font-semibold text-ink-soft">{event.name}</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
        <Stat label="報名人數" value={stats.total} bg="bg-white" />
        <Stat label="已簽到" value={stats.checkedIn} bg="bg-mint-soft" />
        <Stat label="已到場（核對）" value={stats.arrived} bg="bg-sky-soft" />
        <Stat label="提醒信已寄" value={`${stats.sent}/${stats.withEmail}`} bg="bg-yellow-soft" />
        <Stat label="寄送失敗" value={stats.failed} bg={stats.failed ? "bg-pink-soft" : "bg-white"} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="sticker space-y-4 p-6">
          <h2 className="text-xl font-black">🔗 從 Google 試算表同步</h2>
          {isLocal && (
            <p className="rounded-2xl bg-yellow-soft px-4 py-2 text-sm font-bold">
              目前是本機網址，Google 連不到。正式使用請到部署後的網站複製程式碼。
            </p>
          )}
          <ol className="list-decimal space-y-1 pl-5 text-sm font-semibold text-ink-soft">
            <li>打開報名用的 Google 試算表（或 Google 表單的回應試算表），第一列為標題，例如「姓名」「手機」「Email」「單位」「職稱」。</li>
            <li>選單「擴充功能 → Apps Script」，刪除原有內容，貼上下方程式碼並儲存。</li>
            <li>回到試算表重新整理，選單會出現「HiLive → 同步全部報名資料」，第一次執行需按「授權」。</li>
            <li>
              自動同步：Apps Script 左側「觸發條件」→ 新增 → 函式 <code>onFormSubmit</code>、事件「提交表單時」；不是表單的話，改選函式
              <code>syncAll</code>、「時間驅動」每小時。
            </li>
          </ol>
          <div className="relative">
            <pre className="max-h-56 overflow-auto rounded-2xl bg-ink p-4 text-xs leading-relaxed text-white">{script}</pre>
            <div className="absolute right-3 top-3">
              <CopyButton text={script} label="📋 複製程式碼" />
            </div>
          </div>
          <form action={regenerateRegTokenAction.bind(null, event.id)} className="flex flex-wrap items-center gap-3 text-sm font-semibold text-ink-soft">
            <span>{event.regSyncedAt ? `最後同步：${dateFmt.format(event.regSyncedAt)}` : "尚未同步"}</span>
            <ConfirmSubmit message="重新產生後，舊的程式碼會失效，需要重新貼到 Apps Script。確定？" className="btn bg-white !min-h-9 !px-3 !text-sm">
              🔄 重新產生金鑰
            </ConfirmSubmit>
          </form>
          <div className="border-t-2 border-dashed border-ink/15 pt-4">
            <h3 className="font-black">或上傳 CSV</h3>
            <p className="mb-3 text-sm font-semibold text-ink-soft">Excel 請「另存新檔 → CSV UTF-8」。同一人（姓名＋手機）重複匯入會更新資料，不會重複。</p>
            <ImportForm action={importCsvAction.bind(null, event.id)} />
          </div>
        </section>

        <section className="sticker space-y-4 p-6">
          <h2 className="text-xl font-black">✉️ 會前提醒信</h2>
          <p className="text-sm font-semibold text-ink-soft">
            信中附個人報到 QR 與專屬連結，來賓到場出示，工作人員用「報到／領獎台」掃描即可完成報到。
          </p>
          <div className="rounded-2xl bg-cream p-4 text-sm font-semibold">
            <p className="font-black">寄件帳號（依序備援）</p>
            {accounts.length === 0 ? (
              <p className="mt-1 text-pink">尚未設定。請在環境變數設定 SMTP_1_USER／SMTP_1_PASS（Gmail 應用程式密碼）。</p>
            ) : (
              <ul className="mt-1 space-y-0.5">
                {accounts.map((a) => (
                  <li key={a.index}>
                    {a.index}. {a.account} {a.down ? <span className="text-pink">・暫停中（額度或認證問題）</span> : <span className="text-mint">・可用</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <SettingsForm
            action={saveReminderSettingsAction.bind(null, event.id)}
            schedule={event.reminderSchedule}
            note={event.reminderNote}
            requireRoster={event.requireRoster}
            hasStart={!!event.startsAt}
          />
          <div className="space-y-4 border-t-2 border-dashed border-ink/15 pt-4">
            <TestMailForm action={sendTestAction.bind(null, event.id)} />
            <SendNowForm action={sendNowAction.bind(null, event.id)} pendingCount={pendingMail} />
          </div>
        </section>
      </div>

      <section className="sticker p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-black">👥 報名者（{list.total}）</h2>
          <form className="flex gap-2" action="">
            {filter !== "all" && <input type="hidden" name="f" value={filter} />}
            <input name="q" defaultValue={q} placeholder="姓名、單位、Email、手機" className="input !min-h-10 !py-1.5" />
            <button className="btn bg-white !min-h-10 !px-4 !text-sm">搜尋</button>
          </form>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <Link
              key={f.key}
              href={qs({ f: f.key })}
              className={`rounded-full border-2 border-ink px-3 py-1 text-sm font-bold ${f.key === filter ? "bg-ink text-white" : "bg-white"}`}
            >
              {f.label}
            </Link>
          ))}
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className="border-b-2 border-ink/10 text-ink-soft">
                <th className="py-2 pr-3">姓名</th>
                <th className="py-2 pr-3">手機</th>
                {optionalCols.map((k) => (
                  <th key={k} className="py-2 pr-3">
                    {k === "org" ? "單位" : k === "title" ? "職稱" : "Email"}
                  </th>
                ))}
                <th className="py-2 pr-3">報到</th>
                <th className="py-2 pr-3">提醒信</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {list.rows.map((r) => (
                <tr key={r.id} className="border-b border-ink/5 align-top">
                  <td className="py-2 pr-3 font-bold">
                    <a href={ticketPath(event.code, r.id)} target="_blank" rel="noreferrer" className="hover:underline" title="開啟個人報到證">
                      {r.fields.name || "—"}
                    </a>
                  </td>
                  <td className="py-2 pr-3 tabular-nums">{r.fields.phone ?? ""}</td>
                  {optionalCols.map((k) => (
                    <td key={k} className="max-w-[180px] truncate py-2 pr-3">
                      {r.fields[k] ?? ""}
                    </td>
                  ))}
                  <td className="py-2 pr-3 whitespace-nowrap">
                    {r.verifiedAt ? (
                      <span className="font-bold text-mint">✅ {fmtSeq(r.seq)}</span>
                    ) : r.participantId ? (
                      <span className="font-bold text-sky">📱 {fmtSeq(r.seq)}</span>
                    ) : (
                      <span className="text-ink-soft">未到</span>
                    )}
                  </td>
                  <td className="py-2 pr-3">
                    {r.reminderSentAt ? (
                      <span className="whitespace-nowrap text-mint">✓ {dateFmt.format(r.reminderSentAt)}</span>
                    ) : r.reminderError ? (
                      <span className="text-pink" title={r.reminderError}>
                        ✗ {r.reminderError.slice(0, 24)}
                      </span>
                    ) : r.fields.email ? (
                      <span className="text-ink-soft">未寄</span>
                    ) : (
                      <span className="text-ink-soft">無 Email</span>
                    )}
                  </td>
                  <td className="py-2 text-right whitespace-nowrap">
                    {(r.reminderSentAt || r.reminderError) && (
                      <form action={resetReminderAction.bind(null, event.id, r.id)} className="inline">
                        <button className="text-xs font-bold text-ink-soft underline hover:text-ink" title="下次「立即寄送」會再寄一次">
                          重寄
                        </button>
                      </form>
                    )}
                    {!r.participantId && (
                      <form action={deleteRegistrationAction.bind(null, event.id, r.id)} className="ml-3 inline">
                        <ConfirmSubmit message={`確定刪除「${r.fields.name ?? ""}」的報名資料？`} className="text-xs font-bold text-pink underline">
                          刪除
                        </ConfirmSubmit>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
              {list.rows.length === 0 && (
                <tr>
                  <td colSpan={6 + optionalCols.length} className="py-10 text-center font-bold text-ink-soft">
                    {stats.total ? "沒有符合條件的報名者" : "還沒有報名資料，請先同步試算表或上傳 CSV"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {list.pages > 1 && (
          <div className="mt-4 flex items-center justify-center gap-3 font-bold">
            {list.page > 1 && <Link href={qs({ p: list.page - 1 })}>← 上一頁</Link>}
            <span className="text-ink-soft">
              {list.page} / {list.pages}
            </span>
            {list.page < list.pages && <Link href={qs({ p: list.page + 1 })}>下一頁 →</Link>}
          </div>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value, bg }: { label: string; value: number | string; bg: string }) {
  return (
    <div className={`sticker p-4 ${bg}`}>
      <p className="text-sm font-bold text-ink-soft">{label}</p>
      <p className="mt-1 text-3xl font-black tabular-nums">{value}</p>
    </div>
  );
}
