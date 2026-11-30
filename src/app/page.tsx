import Link from "next/link";
import { Brand, Confetti } from "@/components/ui";

const FEATURES = [
  { emoji: "📸", title: "掃碼簽到", desc: "免下載 App，30 秒完成", bg: "bg-pink-soft" },
  { emoji: "🗳️", title: "即時投票", desc: "結果秒上大螢幕", bg: "bg-sky-soft" },
  { emoji: "🧠", title: "搶答問答", desc: "倒數計時、積分排行", bg: "bg-grape-soft" },
  { emoji: "🎟️", title: "電子集章", desc: "園遊會闖關好幫手", bg: "bg-mint-soft" },
  { emoji: "🎁", title: "公正抽獎", desc: "伺服器抽獎、全程稽核", bg: "bg-yellow-soft" },
  { emoji: "📺", title: "大螢幕", desc: "16:9 舞台級動畫", bg: "bg-white" },
];

export default function Home() {
  return (
    <main className="bg-dots relative min-h-dvh overflow-hidden">
      <Confetti dense />
      <div className="relative mx-auto max-w-5xl px-4 py-8">
        <header className="flex items-center justify-between">
          <Brand />
          <Link href="/admin/login" className="btn bg-white !min-h-10 !px-4 !text-sm">
            主辦方登入
          </Link>
        </header>

        <section className="mt-14 text-center animate-rise">
          <p className="inline-block -rotate-2 rounded-full border-[2.5px] border-ink bg-yellow px-4 py-1 font-black">
            尾牙・春酒・園遊會・論壇 都適用
          </p>
          <h1 className="mt-6 text-4xl font-black leading-tight sm:text-6xl">
            掃一下，<span className="highlight">全場嗨起來</span>
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-lg font-semibold text-ink-soft">
            參與者用手機掃 QR Code 就能簽到、投票、搶答、集章、抽獎；主持人一鍵控場，大螢幕即時同步。
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/e/demo" className="btn bg-pink !min-h-14 !px-8 text-white">
              📱 體驗示範活動
            </Link>
            <Link href="/admin" className="btn bg-white !min-h-14 !px-8">
              🎛️ 進入後台
            </Link>
          </div>
        </section>

        <section className="mt-16 grid grid-cols-2 gap-4 sm:grid-cols-3">
          {FEATURES.map((f, i) => (
            <div key={f.title} className={`sticker p-5 animate-rise ${f.bg}`} style={{ animationDelay: `${0.06 * i}s` }}>
              <span className="text-4xl" aria-hidden>
                {f.emoji}
              </span>
              <h2 className="mt-3 text-lg font-black">{f.title}</h2>
              <p className="text-sm font-semibold text-ink-soft">{f.desc}</p>
            </div>
          ))}
        </section>
      </div>
    </main>
  );
}
