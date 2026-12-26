"use client";

import { E } from "@/components/icons";
import Link from "next/link";
import { useRef, useState } from "react";
import { Alert, Button, Confetti } from "@/components/ui";
import { StampSeal } from "@/components/stamp";
import { api } from "@/lib/client-fetch";

type Props = {
  code: string;
  booth: { publicCode: string; name: string; emoji: string; verifyMode: "self" | "code" | "staff"; seed: number };
  initial: { has: boolean; count: number; goal: number; ended: boolean };
};

type StampRes = { stamped: boolean; already: boolean; count: number; goal: number; completedNow: boolean };

export default function StampAction({ code, booth, initial }: Props) {
  const [has, setHas] = useState(initial.has);
  const [fresh, setFresh] = useState(false);
  const [count, setCount] = useState(initial.count);
  const [goal, setGoal] = useState(initial.goal);
  const [completedNow, setCompletedNow] = useState(false);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inflight = useRef(false);

  async function collect(e?: React.FormEvent) {
    e?.preventDefault();
    if (inflight.current) return; // 防止連點
    if (booth.verifyMode === "code" && !/^\d{4}$/.test(pin)) {
      setError("請輸入 4 位數字驗證碼");
      return;
    }
    inflight.current = true;
    setBusy(true);
    setError(null);
    const r = await api<StampRes>(`/api/e/${code}/stamps`, {
      method: "POST",
      code,
      body: JSON.stringify({ booth: booth.publicCode, code: booth.verifyMode === "code" ? pin : undefined }),
    });
    inflight.current = false;
    setBusy(false);
    if (!r.ok) {
      setError(r.error.message);
      if (r.error.code === "wrong_code") setPin("");
      return;
    }
    setHas(true);
    setFresh(r.data.stamped);
    setCount(r.data.count);
    setGoal(r.data.goal);
    setCompletedNow(r.data.completedNow);
    if (r.data.stamped && "vibrate" in navigator) navigator.vibrate?.([30, 40, 60]);
  }

  const progress = Math.min(100, Math.round((count / Math.max(1, goal)) * 100));
  const done = count >= goal;

  if (has) {
    return (
      <section className="sticker relative overflow-hidden p-6 text-center" aria-live="polite">
        {fresh && <Confetti dense />}
        <div className="relative mx-auto grid place-items-center">
          <StampSeal emoji={booth.emoji} label={booth.name} size={150} seed={booth.seed} animate={fresh} />
        </div>
        <h2 className="relative mt-5 text-2xl font-black">{fresh ? "集章成功！" : "這攤已經集過囉"}</h2>
        <p className="relative mt-1 font-semibold text-ink-soft">
          已集 <span className="font-display text-xl text-ink">{count}</span> / {goal} 章
        </p>
        <div className="relative mx-auto mt-3 h-5 max-w-xs overflow-hidden rounded-full border-2 border-ink bg-cream">
          <div className="h-full rounded-full bg-mint transition-[width] duration-700" style={{ width: `${progress}%` }} />
        </div>
        {done && (
          <p className="relative mt-4 rounded-2xl bg-yellow-soft px-4 py-3 font-bold">
            {completedNow ? <><E>🎉 </E>恭喜集滿！你已取得集章抽獎資格</> : <><E>🏅 </E>你已集滿，具備集章抽獎資格</>}
          </p>
        )}
        <div className="relative mt-5 grid grid-cols-2 gap-3">
          <Link href={`/e/${code}/stamps`} className="btn bg-yellow">
            <E i="stamp">🎟️</E> 集章卡
          </Link>
          <Link href={`/e/${code}/home`} className="btn bg-white">
            <E i="home">🏠</E> 回首頁
          </Link>
        </div>
      </section>
    );
  }

  if (initial.ended) {
    return <div className="sticker p-6 text-center text-lg font-bold">活動已結束，集章已截止，謝謝參與！</div>;
  }

  return (
    <form onSubmit={collect} className="sticker space-y-4 p-6 text-center" noValidate>
      <div className="mx-auto grid h-[150px] w-[150px] place-items-center rounded-full border-[3px] border-dashed border-ink/35 text-lg font-black text-ink-soft">
        等你蓋章
      </div>
      {booth.verifyMode === "code" ? (
        <div className="space-y-2">
          <label htmlFor="pin" className="block text-lg font-black">
            輸入攤位<span className="highlight">驗證碼</span>
          </label>
          <p className="text-sm font-semibold text-ink-soft">請向攤位人員索取 4 位數字</p>
          <input
            id="pin"
            className="input mx-auto !w-48 text-center font-display text-3xl tracking-[0.5em]"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{4}"
            maxLength={4}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
            autoFocus
          />
        </div>
      ) : booth.verifyMode === "staff" ? (
        <div className="space-y-3">
          <p className="font-bold">此攤位由工作人員幫你蓋章：打開集章 QR 給攤位人員掃描。</p>
          <Link href={`/e/${code}/stamps`} className="btn bg-grape w-full text-white">
            <E i="qr">🙋</E> 打開我的集章 QR
          </Link>
        </div>
      ) : (
        <p className="text-lg font-bold">點下面的按鈕，把這攤的印章收進集章卡！</p>
      )}
      {error && <Alert>{error}</Alert>}
      {booth.verifyMode !== "staff" && (
        <Button type="submit" block size="lg" disabled={busy}>
          {busy ? "蓋章中…" : <>蓋章<E>！🎯</E></>}
        </Button>
      )}
      <p className="text-sm font-semibold text-ink-soft">
        目前已集 {count} / {goal} 章
      </p>
    </form>
  );
}
