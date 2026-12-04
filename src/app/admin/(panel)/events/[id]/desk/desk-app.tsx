"use client";

import { fmtSeq } from "@/lib/seq";
import { useCallback, useEffect, useRef, useState } from "react";
import { Avatar, Badge, Button, cx } from "@/components/ui";
import { avatarBg } from "@/lib/avatars";
import { api } from "@/lib/client-fetch";
import type { DeskPerson } from "@/server/desk";

type Mode = "checkin" | "claim";
type Res = { people: DeskPerson[]; justVerified: boolean };
type Flash = { tone: "ok" | "warn" | "err"; title: string; sub?: string } | null;

const fmt = (t: number) => new Date(t).toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit" });

/** 掃描成功／失敗的提示音（不需音檔） */
function beep(ok: boolean) {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = ok ? 1046 : 220;
    g.gain.value = 0.08;
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + (ok ? 0.12 : 0.35));
  } catch {
    // 瀏覽器不支援或未允許音效時略過
  }
}

export default function DeskApp({ eventId, drawEnabled }: { eventId: string; drawEnabled: boolean }) {
  const [mode, setMode] = useState<Mode>("checkin");
  const [people, setPeople] = useState<DeskPerson[]>([]);
  const [flash, setFlash] = useState<Flash>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [log, setLog] = useState<{ t: number; text: string }[]>([]);
  const modeRef = useRef(mode);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  const call = useCallback(
    async (body: Record<string, unknown>) => {
      setBusy(true);
      const r = await api<Res>(`/api/admin/events/${eventId}/desk`, { method: "POST", body: JSON.stringify(body), retries: 2 });
      setBusy(false);
      return r;
    },
    [eventId],
  );

  const addLog = (text: string) => setLog((l) => [{ t: Date.now(), text }, ...l].slice(0, 12));

  const onScan = useCallback(
    async (pass: string) => {
      const r = await call({ action: "scan", pass, autoVerify: modeRef.current === "checkin" });
      if (!r.ok) {
        beep(false);
        setFlash({ tone: "err", title: r.error.message });
        return;
      }
      const p = r.data.people[0];
      setPeople(r.data.people);
      if (modeRef.current === "checkin") {
        beep(true);
        if (r.data.justVerified) {
          setFlash({ tone: "ok", title: `✓ ${p.name} 報到成功`, sub: [fmtSeq(p.seq), p.idHint].filter(Boolean).join("・") });
          addLog(`報到 ${p.name}`);
        } else setFlash({ tone: "warn", title: `${p.name} 已經報到過`, sub: p.verifiedAt ? `${fmt(p.verifiedAt)} 由 ${p.verifiedBy ?? ""}` : "" });
      } else {
        const pending = p.wins.filter((w) => w.status === "won" && !w.claimedAt);
        beep(pending.length > 0);
        setFlash(
          pending.length
            ? { tone: "ok", title: `${p.name} 有 ${pending.length} 項獎品待領`, sub: "請核對身分後按「發放」" }
            : p.wins.some((w) => w.status === "won")
              ? { tone: "warn", title: `${p.name} 的獎品都已領取` }
              : { tone: "err", title: `${p.name} 沒有中獎紀錄` },
        );
      }
    },
    [call],
  );

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (!q.trim()) return;
    const r = await call({ action: "search", q });
    if (!r.ok) return setFlash({ tone: "err", title: r.error.message });
    setPeople(r.data.people);
    setFlash(r.data.people.length ? null : { tone: "err", title: "找不到符合的參加者" });
  }

  async function verify(p: DeskPerson) {
    const r = await call(p.kind === "registration" ? { action: "verify_reg", registrationId: p.id } : { action: "verify", participantId: p.id });
    if (!r.ok) return setFlash({ tone: "err", title: r.error.message });
    setPeople(r.data.people);
    beep(true);
    setFlash({ tone: "ok", title: `✓ ${p.name} 報到成功` });
    addLog(`報到 ${p.name}（手動）`);
  }

  async function claim(p: DeskPerson, resultId: string, prize: string) {
    if (!confirm(`發放「${prize}」給 ${p.name}（${p.idHint}）？`)) return;
    const r = await call({ action: "claim", participantId: p.id, resultId });
    if (!r.ok) {
      beep(false);
      return setFlash({ tone: "err", title: r.error.message });
    }
    setPeople(r.data.people);
    beep(true);
    setFlash({ tone: "ok", title: `🎁 已發放「${prize}」給 ${p.name}` });
    addLog(`發放 ${prize} → ${p.name}`);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3">
          {(
            [
              { m: "checkin", t: "📋 報到", d: "掃描後自動完成現場報到" },
              { m: "claim", t: "🎁 領獎", d: drawEnabled ? "掃描後顯示待領獎品" : "未開啟抽獎模組" },
            ] as const
          ).map((o) => (
            <button
              key={o.m}
              type="button"
              disabled={o.m === "claim" && !drawEnabled}
              onClick={() => {
                setMode(o.m);
                setFlash(null);
                setPeople([]);
              }}
              className={cx(
                "focus-ring rounded-3xl border-[2.5px] border-ink p-4 text-left disabled:opacity-40",
                mode === o.m ? "-translate-y-0.5 bg-pink text-white shadow-[0_5px_0_#2b2140]" : "bg-white",
              )}
            >
              <span className="block text-2xl font-black">{o.t}</span>
              <span className={cx("text-sm font-semibold", mode === o.m ? "text-white/85" : "text-ink-soft")}>{o.d}</span>
            </button>
          ))}
        </div>

        <Scanner onCode={onScan} paused={busy} />

        {flash && (
          <div
            role="status"
            className={cx(
              "sticker p-5 animate-pop",
              flash.tone === "ok" ? "bg-mint text-white" : flash.tone === "warn" ? "bg-yellow" : "bg-pink text-white",
            )}
          >
            <p className="text-2xl font-black">{flash.title}</p>
            {flash.sub && <p className="mt-1 font-bold opacity-90">{flash.sub}</p>}
          </div>
        )}

        {people.map((p) => (
          <article key={p.id} className="sticker space-y-4 p-5">
            <div className="flex items-center gap-4">
              <Avatar emoji={p.avatar} bg={avatarBg(p.avatar)} size={64} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-2xl font-black">{p.name}</p>
                <p className="font-semibold text-ink-soft">
                  {p.seq ? `${fmtSeq(p.seq)}・` : ""}
                  {p.idHint}
                  {p.kind === "participant" && p.displayName !== p.name && `・暱稱 ${p.displayName}`}
                </p>
                {p.kind === "registration" && <Badge tone="white">📝 已報名・尚未簽到</Badge>}
              </div>
              {p.verifiedAt ? (
                <Badge tone="mint">✓ 已報到 {fmt(p.verifiedAt)}</Badge>
              ) : (
                <Button type="button" onClick={() => verify(p)} disabled={busy}>
                  完成報到
                </Button>
              )}
            </div>
            {drawEnabled && p.kind === "participant" && (
              <div>
                <h3 className="mb-2 text-sm font-black text-ink-soft">中獎紀錄</h3>
                {p.wins.length === 0 ? (
                  <p className="font-semibold text-ink-soft">沒有中獎紀錄</p>
                ) : (
                  <ul className="space-y-2">
                    {p.wins.map((w) => (
                      <li key={w.resultId} className="flex items-center gap-3 rounded-2xl border-2 border-ink/15 bg-cream px-3 py-2">
                        <span className="text-3xl">{w.emoji}</span>
                        <span className="min-w-0 flex-1 truncate text-lg font-black">{w.prize}</span>
                        {w.status === "backup" ? (
                          <Badge tone="white">備取</Badge>
                        ) : w.claimedAt ? (
                          <Badge tone="mint">
                            ✓ 已領 {fmt(w.claimedAt)}
                            {w.claimedBy ? `・${w.claimedBy}` : ""}
                          </Badge>
                        ) : (
                          <Button type="button" size="sm" onClick={() => claim(p, w.resultId, w.prize)} disabled={busy}>
                            發放
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </article>
        ))}
      </div>

      <aside className="space-y-5">
        <form onSubmit={search} className="sticker space-y-3 p-5">
          <label htmlFor="desk-q" className="block text-lg font-black">
            🔎 手動查詢
          </label>
          <p className="text-sm font-semibold text-ink-soft">參加者手機沒電或沒有 QR 時，用姓名、員工編號、手機末 4 碼查詢</p>
          <input id="desk-q" className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="序號、姓名、員編或手機末 4 碼" />
          <Button type="submit" block disabled={busy}>
            查詢
          </Button>
        </form>
        <section className="sticker p-5">
          <h2 className="text-lg font-black">🕘 本機最近操作</h2>
          {log.length === 0 ? (
            <p className="mt-2 text-sm font-semibold text-ink-soft">尚無紀錄</p>
          ) : (
            <ul className="mt-2 space-y-1 text-sm font-bold">
              {log.map((l, i) => (
                <li key={i} className="flex justify-between gap-2">
                  <span className="truncate">{l.text}</span>
                  <span className="shrink-0 text-ink-soft">{fmt(l.t)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 相機掃描：getUserMedia + jsQR（iPad Safari 不支援 BarcodeDetector）   */
/* ------------------------------------------------------------------ */

function Scanner({ onCode, paused }: { onCode: (code: string) => void; paused: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [on, setOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pausedRef = useRef(paused);
  const onCodeRef = useRef(onCode);
  useEffect(() => {
    pausedRef.current = paused;
    onCodeRef.current = onCode;
  }, [paused, onCode]);

  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    let last = { code: "", at: 0 };
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setError("此瀏覽器無法使用相機。相機需要 https 網址；也可以改用右側的手動查詢。");
          setOn(false);
          return;
        }
        const [{ default: jsQR }, s] = await Promise.all([
          import("jsqr"),
          navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } }, audio: false }),
        ]);
        stream = s;
        if (stopped) return s.getTracks().forEach((t) => t.stop());
        const v = videoRef.current!;
        v.srcObject = s;
        await v.play();
        let lastScan = 0;
        const loop = (t: number) => {
          if (stopped) return;
          raf = requestAnimationFrame(loop);
          if (t - lastScan < 200 || pausedRef.current || v.readyState < 2 || !ctx) return;
          lastScan = t;
          const w = 480;
          const h = Math.round((v.videoHeight / v.videoWidth) * w) || 360;
          canvas.width = w;
          canvas.height = h;
          ctx.drawImage(v, 0, 0, w, h);
          const img = ctx.getImageData(0, 0, w, h);
          const hit = jsQR(img.data, w, h, { inversionAttempts: "dontInvert" });
          // 同一張 QR 3 秒內不重複處理
          if (hit?.data && (hit.data !== last.code || Date.now() - last.at > 3000)) {
            last = { code: hit.data, at: Date.now() };
            onCodeRef.current(hit.data);
          }
        };
        raf = requestAnimationFrame(loop);
      } catch (e) {
        console.warn(e);
        setError("無法開啟相機，請確認已允許相機權限。也可以改用右側的手動查詢。");
        setOn(false);
      }
    })();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [on]);

  return (
    <div className="sticker overflow-hidden">
      <div className="relative aspect-[4/3] max-h-[420px] w-full bg-ink">
        <video ref={videoRef} className={cx("h-full w-full object-cover", !on && "hidden")} playsInline muted />
        {on ? (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className="h-56 w-56 rounded-3xl border-[5px] border-yellow shadow-[0_0_0_9999px_rgb(0_0_0_/_0.35)]" />
          </div>
        ) : (
          <div className="absolute inset-0 grid place-items-center p-6 text-center text-white">
            <div>
              <p className="text-6xl">📷</p>
              <p className="mt-3 text-lg font-bold">掃描來賓的提醒信 QR 或手機上的「我的通行 QR」</p>
              {error && <p className="mt-3 rounded-2xl bg-pink px-4 py-2 font-bold">{error}</p>}
            </div>
          </div>
        )}
      </div>
      <div className="flex items-center justify-between gap-3 p-4">
        <span className="text-sm font-bold text-ink-soft">{on ? (paused ? "處理中…" : "掃描中，請將 QR 對準框內") : "相機未開啟"}</span>
        <Button
          type="button"
          tone={on ? "white" : undefined}
          onClick={() => {
            setError(null);
            setOn((v) => !v);
          }}
        >
          {on ? "關閉相機" : "開啟相機"}
        </Button>
      </div>
    </div>
  );
}
