import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Brand, Confetti } from "@/components/ui";
import { getAdmin } from "@/lib/auth";
import LoginForm from "./login-form";

export const metadata: Metadata = { title: "管理者登入" };

export default async function LoginPage() {
  if (await getAdmin()) redirect("/admin");
  return (
    <main className="bg-dots relative grid min-h-dvh place-items-center overflow-hidden px-4">
      <Confetti dense />
      <div className="relative w-full max-w-sm">
        <div className="mb-6 flex justify-center">
          <Brand className="scale-125" />
        </div>
        <div className="sticker p-6 animate-rise">
          <h1 className="text-2xl font-black">
            主辦方<span className="highlight">後台</span>
          </h1>
          <p className="mt-1 text-sm font-semibold text-ink-soft">登入以管理活動、控制大螢幕</p>
          <LoginForm />
        </div>
      </div>
    </main>
  );
}
