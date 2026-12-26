import { E } from "@/components/icons";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Brand } from "@/components/ui";
import { getMe } from "@/lib/participant";
import { getEventByCode, getState } from "@/server/events";
import { phoneQuiz } from "@/server/quiz";
import QuizApp from "./quiz-app";

export const metadata: Metadata = { title: "搶答問答" };

export default async function QuizPage({ params }: PageProps<"/e/[code]/quiz">) {
  const { code } = await params;
  const event = await getEventByCode(code);
  if (!event || !event.modules.quiz) notFound();
  const me = await getMe(event.id);
  // 還沒簽到：先簽到，完成後回到作答頁
  if (!me) redirect(`/e/${event.code}?next=${encodeURIComponent(`/e/${event.code}/quiz`)}`);
  const [initial, state] = await Promise.all([phoneQuiz(event, me.id), getState(event.id)]);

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
        <QuizApp code={event.code} initial={initial} initialVersion={state.version} initialScene={state.scene} me={{ name: me.displayName, avatar: me.avatar }} />
      </div>
    </main>
  );
}
