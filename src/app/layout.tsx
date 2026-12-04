import type { Metadata, Viewport } from "next";
import { Chiron_GoRound_TC, Fredoka } from "next/font/google";
import "./globals.css";

const round = Chiron_GoRound_TC({
  variable: "--font-round",
  subsets: ["latin"],
  weight: "variable",
  display: "swap",
});

const fredoka = Fredoka({
  variable: "--font-fredoka",
  subsets: ["latin"],
  weight: "variable",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "HiLive 活動即時互動", template: "%s｜HiLive" },
  description: "掃碼即玩的活動互動平台：簽到、投票、問答、集章、抽獎，一次搞定。",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#fff7ec",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-Hant-TW" className={`${round.variable} ${fredoka.variable}`}>
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
