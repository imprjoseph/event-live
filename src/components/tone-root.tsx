import { Noto_Sans_TC } from "next/font/google";
import type { EventMode } from "@/db/schema";
import { proAccent, toneOf } from "@/lib/tone";
import { ToneProvider } from "./tone";

// 只有研討會會用到，不預先載入，避免拖慢其他頁面
const sans = Noto_Sans_TC({ variable: "--font-pro", weight: "variable", display: "swap", preload: false });

/** 依活動模式套用畫面調性；樣式在 globals.css 的 [data-tone="pro"] */
export function ToneRoot({ mode, themeColor, stage, children }: { mode: EventMode; themeColor: string; stage?: boolean; children: React.ReactNode }) {
  const tone = toneOf(mode);
  if (tone === "fun") return <ToneProvider tone="fun">{children}</ToneProvider>;
  return (
    <div data-tone="pro" data-stage={stage ? "" : undefined} className={sans.variable} style={{ "--accent": proAccent(themeColor) } as React.CSSProperties}>
      <ToneProvider tone="pro">{children}</ToneProvider>
    </div>
  );
}
