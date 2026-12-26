import { E } from "@/components/icons";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Brand, Confetti } from "@/components/ui";
import { seedOf } from "@/components/stamp";
import { getMe } from "@/lib/participant";
import { effectiveGoal, getBoothByPublicCode, listBooths, myStampBoothIds } from "@/server/booths";
import { getEventByCode } from "@/server/events";
import StampAction from "./stamp-action";

export const metadata: Metadata = { title: "攤位集章" };

export default async function BoothScanPage({ params }: PageProps<"/e/[code]/b/[booth]">) {
  const { code, booth: boothCode } = await params;
  if (!/^[a-z0-9]{4,16}$/i.test(boothCode)) notFound();
  const event = await getEventByCode(code);
  if (!event) notFound();
  const booth = event.boothsEnabled ? await getBoothByPublicCode(event.id, boothCode) : null;
  if (!booth) notFound();

  // 尚未簽到：先簽到，完成後自動回到這個攤位
  const me = await getMe(event.id);
  if (!me) redirect(`/e/${event.code}?next=${encodeURIComponent(`/e/${event.code}/b/${booth.publicCode}`)}`);

  const [mine, all] = await Promise.all([myStampBoothIds(me.id), listBooths(event.id)]);
  const goal = effectiveGoal(event.stampGoal, all.length);
  const has = mine.has(booth.id);

  return (
    <main className="bg-dots relative min-h-dvh overflow-hidden">
      <Confetti />
      <div className="relative mx-auto flex max-w-md flex-col gap-5 px-4 pb-12 pt-6">
        <header className="flex items-center justify-between">
          <Link href={`/e/${event.code}/home`} className="focus-ring rounded-xl">
            <Brand />
          </Link>
          <Link href={`/e/${event.code}/stamps`} className="btn bg-white !min-h-10 !px-4 !text-sm">
            <E i="stamp">🎟️</E> 我的集章卡
          </Link>
        </header>

        <section className="sticker relative overflow-hidden p-6 text-center animate-rise">
          <p className="text-sm font-bold text-ink-soft">{event.name}</p>
          <div className="mx-auto mt-4 grid h-24 w-24 place-items-center rounded-full border-[2.5px] border-ink bg-yellow-soft text-5xl animate-pop">
            <E i="pin">{booth.emoji}</E>
          </div>
          <h1 className="mt-4 text-[28px] font-black leading-tight">{booth.name}</h1>
          {booth.description && <p className="mt-1 font-semibold text-ink-soft">{booth.description}</p>}
        </section>

        <StampAction
          code={event.code}
          booth={{ publicCode: booth.publicCode, name: booth.name, emoji: booth.emoji, verifyMode: booth.verifyMode, seed: seedOf(booth.id) }}
          initial={{ has, count: mine.size, goal, ended: event.status === "ended" }}
        />
      </div>
    </main>
  );
}
