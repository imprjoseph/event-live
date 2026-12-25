import type { Metadata } from "next";
import Link from "next/link";
import { Brand, Confetti } from "@/components/ui";
import { ROLE_DESC, ROLE_EMOJI, ROLE_LABEL } from "@/lib/roles";
import { getLink } from "@/server/members";
import { getDb } from "@/db";
import { adminUsers } from "@/db/schema";
import { eq } from "drizzle-orm";
import AcceptForm from "./accept-form";

export const metadata: Metadata = { title: "設定後台帳號", robots: { index: false } };

export default async function InvitePage({ params }: PageProps<"/admin/invite/[token]">) {
  const { token } = await params;
  const link = await getLink(token);
  const db = await getDb();
  // 邀請的 Email 已有帳號時，不需要再設密碼，只要確認加入
  const hasAccount =
    link?.kind === "invite" && (await db.select({ id: adminUsers.id }).from(adminUsers).where(eq(adminUsers.email, link.email)).limit(1)).length > 0;

  return (
    <main className="bg-dots relative grid min-h-dvh place-items-center overflow-hidden px-4 py-10">
      <Confetti dense />
      <div className="relative w-full max-w-sm">
        <div className="mb-6 flex justify-center">
          <Brand className="scale-125" />
        </div>
        <div className="sticker animate-rise p-6">
          {!link ? (
            <div className="text-center">
              <p className="text-5xl" aria-hidden>
                🔗
              </p>
              <h1 className="mt-3 text-2xl font-black">連結已失效</h1>
              <p className="mt-2 font-semibold text-ink-soft">連結可能已過期、已經使用過，或被新的連結取代。忘記密碼請重新申請；受邀加入活動請向活動管理者索取新的連結。</p>
              <div className="mt-5 flex flex-wrap justify-center gap-3">
                <Link href="/admin/login" className="btn bg-white">
                  前往登入
                </Link>
                <Link href="/admin/forgot" className="btn bg-white">
                  忘記密碼
                </Link>
              </div>
            </div>
          ) : link.kind === "reset" ? (
            <>
              <h1 className="text-2xl font-black">
                重設<span className="highlight">密碼</span>
              </h1>
              <p className="mt-1 text-sm font-semibold text-ink-soft">
                {link.userName}（{link.email}），請設定新的密碼。完成後其他裝置會自動登出。
              </p>
              <AcceptForm token={token} mode="reset" email={link.email} />
            </>
          ) : (
            <>
              <h1 className="text-2xl font-black">
                歡迎加入<span className="highlight">團隊</span> 🎉
              </h1>
              <p className="mt-2 font-semibold">
                你受邀加入 <span className="font-black">「{link.eventName}」</span>
              </p>
              <div className="mt-3 rounded-2xl border-2 border-ink bg-yellow-soft p-3">
                <p className="font-black">
                  {ROLE_EMOJI[link.role ?? "staff"]} {ROLE_LABEL[link.role ?? "staff"]}
                </p>
                <p className="text-sm font-semibold text-ink-soft">{ROLE_DESC[link.role ?? "staff"]}</p>
              </div>
              {hasAccount ? (
                <p className="mt-4 text-sm font-semibold text-ink-soft">
                  {link.email} 已經有帳號，不需要這個連結。請活動管理者用同一個 Email 再加入一次，你就能直接<Link href="/admin/login" className="font-black underline">登入</Link>看到這個活動。
                </p>
              ) : (
                <AcceptForm token={token} mode="invite" email={link.email} />
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}
