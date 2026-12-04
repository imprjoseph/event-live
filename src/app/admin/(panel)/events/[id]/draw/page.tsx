import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, MODE_LABEL } from "@/components/ui";
import type { PrizePool } from "@/db/schema";
import { getEventRole, requireAdminPage, roleAtLeast } from "@/lib/auth";
import { idHint } from "@/lib/mask";
import { fmtSeq } from "@/lib/seq";
import { ANIMATION_LABEL, POOL_LABEL, eligibleIds, listPrizes, resultsForEvent } from "@/server/draw";
import { getDb } from "@/db";
import { getEventById, getState } from "@/server/events";
import { createPrizeAction, deletePrizeAction, updatePrizeAction } from "@/app/admin/draw-actions";
import { AutoRefresh, ConfirmSubmit } from "../booths/client-bits";
import DrawPanel from "./draw-panel";
import PrizeForm from "./prize-form";

export const metadata: Metadata = { title: "抽獎" };

export default async function DrawPage({ params }: PageProps<"/admin/events/[id]/draw">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = await requireAdminPage();
  const role = await getEventRole(admin, id);
  const event = role ? await getEventById(id) : null;
  if (!event) notFound();
  const canEdit = roleAtLeast(role, "admin");

  const db = await getDb();
  const [prizeList, results, state] = await Promise.all([listPrizes(event.id), resultsForEvent(event.id), getState(event.id)]);
  const pools = await Promise.all(prizeList.map((p) => eligibleIds(db, event, p).then((ids) => ids.length)));
  const scenePrize = state.scene.type === "draw" ? state.scene.prizeId : null;

  const poolOptions: { v: PrizePool; t: string; disabled?: string }[] = [
    { v: "all", t: POOL_LABEL.all },
    { v: "verified", t: POOL_LABEL.verified, disabled: event.modules.desk ? undefined : "需開啟現場報到／領獎" },
    { v: "stamps", t: POOL_LABEL.stamps, disabled: event.boothsEnabled ? undefined : "需開啟攤位集章" },
  ];
  const totals = prizeList.reduce(
    (a, p) => ({ qty: a.qty + p.quantity, won: a.won + p.won, claimed: a.claimed + p.claimed }),
    { qty: 0, won: 0, claimed: 0 },
  );

  return (
    <div className="space-y-8">
      <AutoRefresh seconds={15} />
      <div>
        <Link href={`/admin/events/${event.id}`} className="font-bold text-ink-soft hover:text-ink">
          ← 回活動控制台
        </Link>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
          <div>
            <Badge tone="white">{MODE_LABEL[event.mode]}</Badge>
            <h1 className="mt-2 text-3xl font-black">
              🎁 <span className="highlight">抽獎</span>
            </h1>
            <p className="mt-1 font-semibold text-ink-soft">{event.name}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            {event.modules.desk && (
              <Link href={`/admin/events/${event.id}/desk`} className="btn bg-sky text-white">
                📋 報到／領獎台
              </Link>
            )}
            {roleAtLeast(role, "admin") && (
              <a href={`/api/admin/events/${event.id}/draw.csv`} className="btn bg-mint text-white">
                ⬇️ 匯出得獎名單
              </a>
            )}
          </div>
        </div>
      </div>

      {!event.modules.draw && (
        <div className="sticker bg-yellow-soft p-5 font-bold">此活動尚未開啟抽獎模組。請到活動控制台的「⚙️ 活動設定」勾選「🎁 抽獎」。</div>
      )}

      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          { label: "獎項數", value: prizeList.length, bg: "bg-white" },
          { label: "總名額", value: totals.qty, bg: "bg-yellow-soft" },
          { label: "已抽出", value: totals.won, bg: "bg-pink-soft" },
          { label: "已領獎", value: totals.claimed, bg: "bg-mint-soft" },
        ].map((s) => (
          <div key={s.label} className={`sticker p-5 ${s.bg}`}>
            <p className="text-sm font-bold text-ink-soft">{s.label}</p>
            <p className="mt-1 font-display text-4xl font-bold">{s.value}</p>
          </div>
        ))}
      </section>

      <section className="space-y-5">
        {prizeList.length === 0 && <div className="sticker p-8 text-center font-bold text-ink-soft">還沒有獎項，先在下方新增吧！</div>}
        {prizeList.map((p, i) => {
          const rs = results
            .filter((r) => r.prizeId === p.id)
            .map((r) => ({
              id: r.id,
              name: r.name,
              avatar: r.avatar,
              idText: [fmtSeq(r.seq), idHint(r.fields)].filter(Boolean).join("・"),
              status: r.status,
              claimed: !!r.claimedAt,
              revokeReason: r.revokeReason,
              promoted: !!r.promotedAt,
            }));
          return (
            <article key={p.id} className={`sticker p-6 ${scenePrize === p.id ? "ring-4 ring-pink/40" : ""}`}>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-4">
                  <span className="grid h-16 w-16 place-items-center rounded-2xl border-[2.5px] border-ink bg-yellow-soft text-4xl">{p.emoji}</span>
                  <div>
                    <h2 className="text-2xl font-black">{p.name}</h2>
                    <div className="mt-1 flex flex-wrap gap-2">
                      <Badge tone="pink">
                        已抽 {p.won} / {p.quantity}
                      </Badge>
                      <Badge tone="white">資格：{POOL_LABEL[p.pool]}</Badge>
                      <Badge tone="white">動畫：{ANIMATION_LABEL[p.animation]}</Badge>
                      {p.allowRepeatWinner && <Badge tone="yellow">可重複中獎</Badge>}
                      {p.claimed > 0 && <Badge tone="mint">已領 {p.claimed}</Badge>}
                    </div>
                  </div>
                </div>
              </div>
              {event.modules.draw && (
                <DrawPanel eventId={event.id} prizeId={p.id} remaining={p.remaining} poolSize={pools[i]} onScreen={scenePrize === p.id} results={rs} />
              )}
              {canEdit && (
                <details className="group mt-4 rounded-3xl border-2 border-dashed border-ink/30 p-4">
                  <summary className="cursor-pointer list-none font-bold text-ink-soft group-open:mb-4">✏️ 編輯獎項</summary>
                  <PrizeForm action={updatePrizeAction.bind(null, event.id, p.id)} defaults={p} submitLabel="儲存獎項" pools={poolOptions} />
                  {rs.length === 0 && (
                    <form action={deletePrizeAction.bind(null, event.id, p.id)} className="mt-4 border-t-2 border-dashed border-ink/20 pt-4">
                      <ConfirmSubmit message={`確定刪除獎項「${p.name}」？`} className="btn bg-pink text-white !min-h-10 !px-4 !text-sm">
                        🗑️ 刪除獎項
                      </ConfirmSubmit>
                    </form>
                  )}
                </details>
              )}
            </article>
          );
        })}
      </section>

      {canEdit && event.modules.draw && (
        <section className="sticker p-6">
          <h2 className="mb-4 text-xl font-black">➕ 新增獎項</h2>
          <PrizeForm action={createPrizeAction.bind(null, event.id)} submitLabel="新增獎項 🎉" pools={poolOptions} resetOnSuccess />
        </section>
      )}
    </div>
  );
}
