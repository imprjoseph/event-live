import type { Metadata } from "next";
import { Brand } from "@/components/ui";
import { getBoothByStaffKey } from "@/server/booths";
import { getEventById } from "@/server/events";
import StaffStampApp from "./staff-stamp-app";

// 連結本身就是通行憑證：不讓搜尋引擎收錄，也不把網址帶到其他網站
export const metadata: Metadata = { title: "攤位集章", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function StaffStampPage({ params }: PageProps<"/stamp/[key]">) {
  const { key } = await params;
  const booth = await getBoothByStaffKey(key);
  const event = booth ? await getEventById(booth.eventId) : null;

  if (!booth || !event) {
    return (
      <main className="bg-dots grid min-h-dvh place-items-center px-4">
        <div className="sticker max-w-sm p-8 text-center">
          <Brand className="justify-center" />
          <p className="mt-5 text-5xl">🔒</p>
          <h1 className="mt-3 text-2xl font-black">連結已失效</h1>
          <p className="mt-2 font-semibold text-ink-soft">主辦單位可能已重新產生這個攤位的工作人員連結，請向主辦單位索取新連結。</p>
        </div>
      </main>
    );
  }

  const closed = !event.boothsEnabled ? "此活動目前未開放集章" : event.status === "ended" ? "活動已結束，集章已截止" : event.anonymizedAt ? "活動資料已清除" : null;
  return <StaffStampApp staffKey={key} booth={{ name: booth.name, emoji: booth.emoji }} eventName={event.name} closed={closed} />;
}
