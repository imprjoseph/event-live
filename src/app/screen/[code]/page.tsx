import { ToneRoot } from "@/components/tone-root";
import type { Metadata } from "next";
import { ApiError } from "@/lib/http";
import { qrSvg } from "@/lib/qr";
import { baseUrl } from "@/lib/url";
import { requireScreen, screenSnapshot } from "@/server/screen";
import ScreenApp from "./screen-app";

export const metadata: Metadata = { title: "大螢幕" };

export default async function ScreenPage({ params, searchParams }: PageProps<"/screen/[code]">) {
  const { code } = await params;
  const t = (await searchParams).t;
  const token = typeof t === "string" ? t : null;
  const event = await requireScreen(code, token).catch((e) => {
    if (e instanceof ApiError) return null;
    throw e;
  });
  if (!event) {
    return (
        <main className="grid min-h-dvh place-items-center bg-ink p-8 text-center text-white">
          <div>
            <p className="text-6xl">🔒</p>
            <p className="mt-4 text-2xl font-bold">大螢幕連結無效或已更新</p>
            <p className="mt-2 text-white/70">請從後台「大螢幕」區塊重新開啟連結</p>
          </div>
        </main>
    );
  }
  const snap = await screenSnapshot(event);
  // 開啟現場自助報到時，大螢幕 QR 直接導向報到頁（未簽到者可一次完成簽到＋報到）
  const joinUrl = `${await baseUrl()}/e/${event.code}${event.modules.onsite ? "/onsite" : ""}`;
  const base = await baseUrl();
  const pollUrl = `${base}/e/${event.code}/poll`;
  const quizUrl = `${base}/e/${event.code}/quiz`;
  const [qr, pollQr, quizQr] = await Promise.all([
    qrSvg(joinUrl),
    event.modules.poll ? qrSvg(pollUrl) : Promise.resolve(""),
    event.modules.quiz ? qrSvg(quizUrl) : Promise.resolve(""),
  ]);
  return (
    <ToneRoot mode={event.mode} themeColor={event.themeColor} stage>
      <ScreenApp code={event.code} token={token!} initial={snap} joinUrl={joinUrl} qr={qr} pollUrl={pollUrl} pollQr={pollQr} quizUrl={quizUrl} quizQr={quizQr} />
    </ToneRoot>
  );
}
