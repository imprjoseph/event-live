"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import QrScanner from "@/components/qr-scanner";
import { Avatar, Badge, Brand, Button, cx } from "@/components/ui";
import { avatarBg } from "@/lib/avatars";
import { api } from "@/lib/client-fetch";
import { fmtSeq } from "@/lib/seq";
import type { StaffGuest, StampOutcome } from "@/server/booths";

type StampRes = { guest: StaffGuest; result: StampOutcome; visits: number };
type Last =
  | { kind: "ok" | "already"; guest: StaffGuest; result: StampOutcome; at: number }
  | { kind: "error"; message: string; at: number };

export default function StaffStampApp({
  staffKey,
  booth,
  eventName,
  closed,
}: {
  staffKey: string;
  booth: { name: string; emoji: string };
  eventName: string;
  closed: string | null;
}) {
  const url = `/api/stamp/${staffKey}`;
  const [visits, setVisits] = useState<number | null>(null);
  const [last, setLast] = useState<Last | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [guests, setGuests] = useState<StaffGuest[] | null>(null);
  const inflight = useRef(false);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const r = await api<{ visits: number }>(url, { retries: 1 });
      if (alive && r.ok) setVisits(r.data.visits);
    };
    void load();
    const id = setInterval(() => document.visibilityState === "visible" && void load(), 30_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [url]);

  const send = useCallback(
    async (body: object) => {
      if (inflight.current) return;
      inflight.current = true;
      setBusy(true);
      try {
        const r = await api<StampRes>(url, { method: "POST", body: JSON.stringify(body) });
        if (!r.ok) {
          setLast({ kind: "error", message: r.error.message, at: Date.now() });
          navigator.vibrate?.([60, 60, 60]);
          return;
        }
        const { guest, result } = r.data;
        setVisits(r.data.visits);
        setLast({ kind: result.stamped ? "ok" : "already", guest, result, at: Date.now() });
        setGuests((list) => list?.map((g) => (g.id === guest.id ? guest : g)) ?? null);
        navigator.vibrate?.(result.stamped ? 120 : [40, 40]);
      } finally {
        inflight.current = false;
        setBusy(false);
      }
    },
    [url],
  );

  const onScan = useCallback((pass: string) => void send({ action: "scan", pass }), [send]);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    const term = q.trim();
    if (!term) return;
    const r = await api<{ guests: StaffGuest[] }>(url, { method: "POST", body: JSON.stringify({ action: "search", q: term }) });
    if (r.ok) setGuests(r.data.guests);
    else setLast({ kind: "error", message: r.error.message, at: Date.now() });
  }

  return (
    <main className="bg-dots min-h-dvh">
      <div className="mx-auto flex max-w-md flex-col gap-4 px-4 pb-12 pt-5">
        <header className="flex items-center justify-between gap-3">
          <Brand />
          <Badge tone="grape">🙋 工作人員</Badge>
        </header>

        <section className="sticker flex items-center gap-4 bg-yellow-soft p-5">
          <span className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl border-[2.5px] border-ink bg-white text-4xl">{booth.emoji}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-ink-soft">{eventName}</p>
            <h1 className="truncate text-2xl font-black">{booth.name}</h1>
          </div>
          <div className="text-right">
            <p className="font-display text-3xl leading-none">{visits ?? "–"}</p>
            <p className="text-xs font-bold text-ink-soft">人已集章</p>
          </div>
        </section>

        {closed ? (
          <div className="sticker p-6 text-center">
            <p className="text-4xl">⏸️</p>
            <p className="mt-2 text-lg font-black">{closed}</p>
          </div>
        ) : (
          <>
            <Result last={last} />

            <QrScanner
              onCode={onScan}
              paused={busy}
              hint="請來賓打開手機集章卡的「我的集章 QR」，對準框內就會自動蓋章"
              fallback="也可以改用下方的序號或暱稱查詢"
            />

            <section className="sticker space-y-3 p-5">
              <h2 className="text-lg font-black">🔎 手動查詢</h2>
              <p className="text-sm font-semibold text-ink-soft">來賓手機沒電或掃不到時，輸入報到序號（例如 23）或暱稱。</p>
              <form onSubmit={search} className="flex gap-2">
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  maxLength={30}
                  inputMode="search"
                  enterKeyHint="search"
                  className="input min-w-0 flex-1"
                  placeholder="序號或暱稱"
                  aria-label="序號或暱稱"
                />
                <Button type="submit" tone="ink" disabled={!q.trim()}>
                  查詢
                </Button>
              </form>
              {guests && guests.length === 0 && <p className="font-bold text-ink-soft">找不到符合的來賓</p>}
              {guests && guests.length > 0 && (
                <ul className="space-y-2">
                  {guests.map((g) => (
                    <li key={g.id} className="flex items-center gap-3 rounded-2xl border-2 border-ink bg-white px-3 py-2">
                      <Avatar emoji={g.avatar} bg={avatarBg(g.avatar)} size={40} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-black">{g.displayName}</p>
                        <p className="text-xs font-bold text-ink-soft">
                          {fmtSeq(g.seq)}・已集 {g.count} 章
                        </p>
                      </div>
                      {g.stamped ? (
                        <Badge tone="mint">✓ 已蓋</Badge>
                      ) : (
                        <Button type="button" size="sm" disabled={busy} onClick={() => void send({ action: "stamp", participantId: g.id })}>
                          蓋章
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <p className="px-2 text-center text-xs font-semibold text-ink-soft">
              這個連結只能幫「{booth.name}」集章，請勿轉傳給來賓。每次蓋章都會留下紀錄。
            </p>
          </>
        )}
      </div>
    </main>
  );
}

function Result({ last }: { last: Last | null }) {
  if (!last) return null;
  if (last.kind === "error") {
    return (
      <div key={last.at} role="alert" className="sticker bg-pink-soft p-5 text-center animate-rise">
        <p className="text-4xl">⚠️</p>
        <p className="mt-1 text-lg font-black">{last.message}</p>
      </div>
    );
  }
  const { guest, result } = last;
  const ok = last.kind === "ok";
  return (
    <div key={last.at} role="status" className={cx("sticker flex items-center gap-4 p-5 animate-rise", ok ? "bg-mint-soft" : "bg-yellow-soft")}>
      <Avatar emoji={guest.avatar} bg={avatarBg(guest.avatar)} size={64} />
      <div className="min-w-0 flex-1">
        <p className="text-xl font-black">{ok ? "✅ 蓋章成功" : "👌 已經蓋過了"}</p>
        <p className="truncate font-bold">
          {guest.displayName} <span className="text-sm text-ink-soft">{fmtSeq(guest.seq)}</span>
        </p>
        <p className="text-sm font-bold text-ink-soft">
          已集 {result.count} / {result.goal} 章
          {result.completedNow && <span className="ml-1 text-pink">🏅 剛好集滿！</span>}
        </p>
      </div>
    </div>
  );
}
