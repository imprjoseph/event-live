"use client";

import { E } from "@/components/icons";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * 「我的集章 QR」：給攤位工作人員掃描代為集章。
 * 打開時每 4 秒更新集章卡（最多 3 分鐘），工作人員蓋完章這裡就會出現新印章。
 */
export default function PassQr({ svg, defaultOpen, count }: { svg: string; defaultOpen: boolean; count: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(defaultOpen);
  const [seen, setSeen] = useState(count);
  const [got, setGot] = useState(false);

  // 章數增加：顯示提示並震動
  if (count !== seen) {
    setSeen(count);
    if (count > seen) setGot(true);
  }
  useEffect(() => {
    if (got && typeof navigator !== "undefined") navigator.vibrate?.(80);
  }, [got]);

  useEffect(() => {
    if (!open) return;
    const started = Date.now();
    const id = setInterval(() => {
      if (Date.now() - started > 180_000) return clearInterval(id);
      if (document.visibilityState === "visible") router.refresh();
    }, 4000);
    return () => clearInterval(id);
  }, [open, router]);

  return (
    <details
      className="sticker p-5 animate-rise"
      open={open}
      onToggle={(e) => {
        setOpen(e.currentTarget.open);
        setGot(false);
      }}
    >
      <summary className="cursor-pointer text-lg font-black"><E i="qr">🙋</E> 我的集章 QR</summary>
      <div className="mt-3 flex flex-col items-center text-center">
        {got && <p className="mb-3 rounded-full bg-mint px-4 py-1 font-black text-white animate-rise"><E>🎉 </E>蓋章成功！</p>}
        <div className="w-60 rounded-3xl border-[2.5px] border-ink bg-white p-3 [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
        <p className="mt-3 text-sm font-semibold text-ink-soft">有些攤位由工作人員幫你蓋章：把這個 QR 給攤位人員掃描即可。此 QR 不含個人資料，請勿分享給他人。</p>
      </div>
    </details>
  );
}
