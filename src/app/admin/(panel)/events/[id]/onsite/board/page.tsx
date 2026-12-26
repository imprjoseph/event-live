import { ToneRoot } from "@/components/tone-root";
import { E } from "@/components/icons";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LogoMark } from "@/components/ui";
import { getEventRole, requireAdminPage } from "@/lib/auth";
import { qrSvg } from "@/lib/qr";
import { baseUrl } from "@/lib/url";
import { getEventById } from "@/server/events";
import { LiveCode, LiveCount } from "../live-code";

export const metadata: Metadata = { title: "報到碼看板" };

/** 入口平板／第二螢幕用的全螢幕報到碼看板（需登入，工作人員以上） */
export default async function OnsiteBoardPage({ params }: PageProps<"/admin/events/[id]/onsite/board">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = await requireAdminPage();
  const role = await getEventRole(admin, id);
  const event = role ? await getEventById(id) : null;
  if (!event || !event.modules.onsite) notFound();
  const url = `${await baseUrl()}/e/${event.code}/onsite`;
  const qr = await qrSvg(url);

  return (
    <ToneRoot mode={event.mode} themeColor={event.themeColor} stage>
    <div className="stage-bg fixed inset-0 z-50 flex flex-col overflow-hidden bg-ink text-white" style={{ background: `radial-gradient(circle at 20% 10%, ${event.themeColor}55, transparent 55%), #2b2140` }}>
      <header className="flex items-center justify-between px-[4vh] py-[3vh]">
        <div className="flex items-center gap-[1.5vh] text-[3.2vh] font-black">
          <LogoMark size={44} /> {event.name}
        </div>
        <div className="rounded-full border-[0.5vh] border-white/30 px-[2.5vh] py-[0.8vh] text-[3vh] font-black">
          已報到 <LiveCount eventId={event.id} />
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center gap-[8vh] px-[6vh]">
        <div className="flex flex-col items-center">
          <div
            className="h-[42vh] w-[42vh] rounded-[4vh] border-[1vh] border-[#1c1530] bg-white p-[2.4vh] shadow-[0_1.4vh_0_#1c1530] [&>svg]:h-full [&>svg]:w-full"
            dangerouslySetInnerHTML={{ __html: qr }}
          />
          <p className="mt-[3vh] text-[4.4vh] font-black"><E>① </E>手機掃描 QR</p>
        </div>
        <div className="flex flex-col items-center">
          <LiveCode eventId={event.id} size="xl" />
          <p className="mt-[2vh] text-[4.4vh] font-black"><E>② </E>輸入報到碼</p>
        </div>
      </main>
      <footer className="bg-pink py-[2.4vh] text-center text-[3.6vh] font-black"><E>📍 歡迎光臨！</E>掃碼輸入報到碼，免排隊完成報到</footer>
    </div>
    </ToneRoot>
  );
}
