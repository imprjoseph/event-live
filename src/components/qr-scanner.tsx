"use client";

import { useEffect, useRef, useState } from "react";
import { Button, cx } from "@/components/ui";

/* ------------------------------------------------------------------ */
/* 相機掃描：getUserMedia + jsQR（iPad Safari 不支援 BarcodeDetector）   */
/* ------------------------------------------------------------------ */

export default function QrScanner({
  onCode,
  paused,
  hint,
  fallback = "也可以改用手動查詢",
}: {
  onCode: (code: string) => void;
  paused: boolean;
  /** 相機未開啟時的說明 */
  hint: string;
  /** 無法使用相機時的替代方式說明 */
  fallback?: string;
}) {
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
          setError(`此瀏覽器無法使用相機。相機需要 https 網址；${fallback}。`);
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
        setError(`無法開啟相機，請確認已允許相機權限。${fallback}。`);
        setOn(false);
      }
    })();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [on, fallback]);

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
              <p className="mt-3 text-lg font-bold">{hint}</p>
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
