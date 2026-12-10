import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, MODE_LABEL } from "@/components/ui";
import { getEventRole, requireAdminPage, roleAtLeast } from "@/lib/auth";
import { qrSvg } from "@/lib/qr";
import { baseUrl } from "@/lib/url";
import { boothStaffKey, boothSummary, effectiveGoal, listBooths } from "@/server/booths";
import { getEventById } from "@/server/events";
import { createBoothAction, deleteBoothAction, resetStaffLinkAction, rotateBoothCodeAction, updateBoothAction } from "@/app/admin/booth-actions";
import CopyButton from "../copy-button";
import BoothForm from "./booth-form";
import { AutoRefresh, ConfirmSubmit } from "./client-bits";

export const metadata: Metadata = { title: "攤位與集章" };

const BAR_COLORS = ["bg-pink", "bg-yellow", "bg-mint", "bg-sky", "bg-grape", "bg-peach"];

export default async function BoothsPage({ params }: PageProps<"/admin/events/[id]/booths">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = await requireAdminPage();
  const role = await getEventRole(admin, id);
  const event = role ? await getEventById(id) : null;
  if (!event) notFound();
  const canEdit = roleAtLeast(role, "admin");

  const list = await listBooths(event.id);
  const goal = effectiveGoal(event.stampGoal, list.length);
  const [summary, base] = await Promise.all([boothSummary(event.id, goal), baseUrl()]);
  const visitsById = new Map(summary.booths.map((b) => [b.id, b.visits]));
  const max = Math.max(1, ...summary.booths.map((b) => b.visits));
  const qrs = await Promise.all(list.map((b) => qrSvg(`${base}/e/${event.code}/b/${b.publicCode}`)));
  // 工作人員連結等同通行憑證，只給 admin 以上看
  const staffUrls = canEdit ? list.map((b) => `${base}/stamp/${boothStaffKey(b)}`) : [];
  const staffQrs = canEdit ? await Promise.all(staffUrls.map((u) => qrSvg(u))) : [];

  return (
    <div className="space-y-8">
      <AutoRefresh />
      <div>
        <Link href={`/admin/events/${event.id}`} className="font-bold text-ink-soft hover:text-ink">
          ← 回活動控制台
        </Link>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
          <div>
            <Badge tone="white">{MODE_LABEL[event.mode]}</Badge>
            <h1 className="mt-2 text-3xl font-black">
              🎪 攤位<span className="highlight">集章</span>
            </h1>
            <p className="mt-1 font-semibold text-ink-soft">{event.name}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <a href={`/api/admin/events/${event.id}/booths.csv`} className="btn bg-mint text-white">
              ⬇️ 匯出 CSV
            </a>
            {list.length > 0 && (
              <a href={`/admin/events/${event.id}/booths/print`} target="_blank" rel="noreferrer" className="btn bg-white">
                🖨️ 列印攤位 QR
              </a>
            )}
          </div>
        </div>
      </div>

      {!event.boothsEnabled && (
        <div className="sticker bg-yellow-soft p-5 font-bold">
          此活動尚未開放攤位集章，參與者手機上看不到集章功能。請到活動控制台的「⚙️ 活動設定」勾選「
          {event.mode === "forum" ? "研討會設有展攤" : "開放攤位集章"}」。
        </div>
      )}

      {/* 統計 */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          { label: "攤位數", value: list.length, bg: "bg-white" },
          { label: "總參觀人次", value: summary.totalStamps, bg: "bg-pink-soft" },
          { label: "參與集章人數", value: summary.visitors, sub: `簽到 ${summary.checkins} 人`, bg: "bg-sky-soft" },
          { label: `集滿 ${goal} 章`, value: summary.completed, sub: "可抽集章獎", bg: "bg-mint-soft" },
        ].map((s) => (
          <div key={s.label} className={`sticker p-5 ${s.bg}`}>
            <p className="text-sm font-bold text-ink-soft">{s.label}</p>
            <p className="mt-1 font-display text-4xl font-bold">{s.value}</p>
            {s.sub && <p className="text-sm font-semibold text-ink-soft">{s.sub}</p>}
          </div>
        ))}
      </section>

      {/* 各攤參觀數 */}
      <section className="sticker p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xl font-black">📊 各攤參觀人數</h2>
          <p className="text-sm font-semibold text-ink-soft">參觀人數＝在該攤完成集章的不重複人數，每 10 秒自動更新</p>
        </div>
        {summary.booths.length === 0 ? (
          <p className="mt-6 text-center font-bold text-ink-soft">還沒有攤位，先在下方新增吧！</p>
        ) : (
          <ol className="mt-5 space-y-3">
            {summary.booths.map((b, i) => (
              <li key={b.id} className="grid grid-cols-[2rem_minmax(8rem,14rem)_1fr_5.5rem] items-center gap-3">
                <span className="text-center font-display text-lg font-bold">{i + 1}</span>
                <span className="truncate font-bold">
                  {b.emoji} {b.name}
                </span>
                <span className="h-7 overflow-hidden rounded-full border-2 border-ink bg-cream">
                  <span
                    className={`block h-full rounded-full ${BAR_COLORS[i % BAR_COLORS.length]}`}
                    style={{ width: `${(b.visits / max) * 100}%`, minWidth: b.visits ? "1.25rem" : 0 }}
                  />
                </span>
                <span className="text-right">
                  <span className="font-display text-xl font-bold">{b.visits}</span>
                  <span className="ml-1 text-xs font-bold text-ink-soft">
                    {summary.checkins ? `${Math.round((b.visits / summary.checkins) * 100)}%` : ""}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>

      {/* 攤位列表 */}
      <section className="space-y-4">
        <h2 className="text-xl font-black">🏷️ 攤位列表</h2>
        <div className="grid gap-4 lg:grid-cols-2">
          {list.map((b, i) => {
            const url = `${base}/e/${event.code}/b/${b.publicCode}`;
            return (
              <article key={b.id} className="sticker flex flex-col gap-4 p-5">
                <div className="flex gap-4">
                  <div
                    className="w-28 shrink-0 rounded-2xl border-2 border-ink bg-white p-1.5 [&>svg]:h-auto [&>svg]:w-full"
                    dangerouslySetInnerHTML={{ __html: qrs[i] }}
                  />
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-xl font-black">
                      {b.emoji} {b.name}
                    </h3>
                    {b.description && <p className="truncate text-sm font-semibold text-ink-soft">{b.description}</p>}
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Badge tone="pink">參觀 {visitsById.get(b.id) ?? 0} 人</Badge>
                      {b.verifyMode === "code" ? (
                        <Badge tone="yellow">
                          驗證碼 <span className="font-display tracking-widest">{b.verifyCode}</span>
                        </Badge>
                      ) : b.verifyMode === "staff" ? (
                        <Badge tone="grape">🙋 工作人員集章</Badge>
                      ) : (
                        <Badge tone="white">掃碼即集章</Badge>
                      )}
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <CopyButton text={url} label="複製網址" />
                      <a
                        className="btn bg-yellow !min-h-10 !px-4 !text-sm"
                        download={`${event.code}-booth-${b.name}.svg`}
                        href={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrs[i])}`}
                      >
                        下載 QR
                      </a>
                    </div>
                  </div>
                </div>
                {canEdit && (
                  <details className="group rounded-3xl border-2 border-ink bg-grape-soft p-4">
                    <summary className="cursor-pointer list-none font-bold group-open:mb-4">
                      🙋 工作人員連結
                      <span className="ml-2 text-sm font-semibold text-ink-soft">攤位人員用手機開啟，掃來賓的集章 QR 代為蓋章</span>
                    </summary>
                    <div className="flex gap-4">
                      <div
                        className="w-28 shrink-0 rounded-2xl border-2 border-ink bg-white p-1.5 [&>svg]:h-auto [&>svg]:w-full"
                        dangerouslySetInnerHTML={{ __html: staffQrs[i] }}
                      />
                      <div className="min-w-0 flex-1 space-y-2 text-sm font-semibold">
                        <p>不用登入，只能幫「{b.name}」集章，看不到任何個資；每次蓋章都會記在操作紀錄。請只交給這一攤的工作人員。</p>
                        <p className="text-ink-soft">攤位人員用手機相機掃左邊的 QR，或把連結傳給他。外流時按「重新產生」，舊連結立即失效。</p>
                        <div className="flex flex-wrap gap-2">
                          <CopyButton text={staffUrls[i]} label="複製連結" />
                          <form action={resetStaffLinkAction.bind(null, event.id, b.id)}>
                            <ConfirmSubmit
                              message={`重新產生後，「${b.name}」目前的工作人員連結會立即失效，需要把新連結再傳給攤位人員。確定？`}
                              className="btn bg-white !min-h-10 !px-4 !text-sm"
                            >
                              🔄 重新產生
                            </ConfirmSubmit>
                          </form>
                        </div>
                      </div>
                    </div>
                  </details>
                )}
                {canEdit && (
                  <details className="group rounded-3xl border-2 border-dashed border-ink/30 p-4">
                    <summary className="cursor-pointer list-none font-bold text-ink-soft group-open:mb-4">✏️ 編輯／刪除</summary>
                    <BoothForm
                      action={updateBoothAction.bind(null, event.id, b.id)}
                      defaults={b}
                      submitLabel="儲存攤位"
                    />
                    <div className="mt-4 flex flex-wrap gap-2 border-t-2 border-dashed border-ink/20 pt-4">
                      {b.verifyMode === "code" && (
                        <form action={rotateBoothCodeAction.bind(null, event.id, b.id)}>
                          <ConfirmSubmit message="重新產生後舊驗證碼立即失效，確定？" className="btn bg-white !min-h-10 !px-4 !text-sm">
                            🔄 重新產生驗證碼
                          </ConfirmSubmit>
                        </form>
                      )}
                      <form action={deleteBoothAction.bind(null, event.id, b.id)}>
                        <ConfirmSubmit
                          message={`刪除「${b.name}」會一併刪除此攤 ${visitsById.get(b.id) ?? 0} 筆集章紀錄，且無法復原。確定刪除？`}
                          className="btn bg-pink text-white !min-h-10 !px-4 !text-sm"
                        >
                          🗑️ 刪除攤位
                        </ConfirmSubmit>
                      </form>
                    </div>
                  </details>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {canEdit && (
        <section className="sticker p-6">
          <h2 className="mb-4 text-xl font-black">➕ 新增攤位</h2>
          <BoothForm action={createBoothAction.bind(null, event.id)} submitLabel="新增攤位 🎉" resetOnSuccess />
        </section>
      )}
    </div>
  );
}
