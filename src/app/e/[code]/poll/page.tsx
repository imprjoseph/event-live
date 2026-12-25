import { E } from "@/components/icons";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Brand } from "@/components/ui";
import { getMe } from "@/lib/participant";
import { getEventByCode, getState } from "@/server/events";
import { phonePolls } from "@/server/polls";
import PollApp from "./poll-app";

export const metadata: Metadata = { title: "即時投票" };

export default async function PollPage({ params, searchParams }: PageProps<"/e/[code]/poll">) {
  const { code } = await params;
  const sp = await searchParams;
  const event = await getEventByCode(code);
  if (!event || !event.modules.poll) notFound();
  const me = await getMe(event.id);
  // 還沒簽到：先簽到，完成後回到投票頁
  if (!me) redirect(`/e/${event.code}?next=${encodeURIComponent(`/e/${event.code}/poll`)}`);
  const [initial, state] = await Promise.all([phonePolls(event, me.id), getState(event.id)]);

  return (
    <main className="bg-dots relative min-h-dvh overflow-hidden">
      <div className="relative mx-auto flex max-w-md flex-col gap-5 px-4 pb-16 pt-6">
        <header className="flex items-center justify-between">
          <Link href={`/e/${event.code}/home`} className="focus-ring rounded-xl">
            <Brand />
          </Link>
          <Link href={`/e/${event.code}/home`} className="btn bg-white !min-h-10 !px-4 !text-sm">
            <E i="home">🏠</E> 首頁
          </Link>
        </header>
        <section className="sticker bg-sky-soft p-5 animate-rise">
          <p className="text-sm font-bold text-ink-soft">{event.name}</p>
          <h1 className="text-[28px] font-black">
            即時<span className="highlight">投票</span><E> 🗳️</E>
          </h1>
          <p className="mt-1 text-sm font-semibold text-ink-soft">每題每人一票，結果會即時出現在大螢幕上</p>
        </section>
        <PollApp code={event.code} initial={initial} initialVersion={state.version} focus={typeof sp.id === "string" ? sp.id : null} />
      </div>
    </main>
  );
}
