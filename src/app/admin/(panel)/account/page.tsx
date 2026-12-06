import type { Metadata } from "next";
import Link from "next/link";
import { requireAdminPage } from "@/lib/auth";
import PasswordForm from "./password-form";

export const metadata: Metadata = { title: "我的帳號" };

export default async function AccountPage() {
  const admin = await requireAdminPage();
  return (
    <div className="mx-auto max-w-md space-y-6">
      <div>
        <Link href="/admin" className="font-bold text-ink-soft hover:text-ink">
          ← 回活動列表
        </Link>
        <h1 className="mt-3 text-3xl font-black">
          我的<span className="highlight">帳號</span>
        </h1>
        <p className="mt-1 font-semibold text-ink-soft">
          {admin.name}・{admin.email}
        </p>
      </div>
      <section className="sticker p-6" aria-labelledby="pw-h">
        <h2 id="pw-h" className="text-xl font-black">
          🔑 變更密碼
        </h2>
        <p className="mt-1 text-sm font-semibold text-ink-soft">更新後，其他裝置上的登入會自動登出。</p>
        <PasswordForm email={admin.email} />
      </section>
    </div>
  );
}
