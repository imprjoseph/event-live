import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Brand, Confetti } from "@/components/ui";
import { getAdmin } from "@/lib/auth";
import ForgotForm from "./forgot-form";

export const metadata: Metadata = { title: "忘記密碼", robots: { index: false } };

export default async function ForgotPage() {
  if (await getAdmin()) redirect("/admin/account");
  return (
    <main className="bg-dots relative grid min-h-dvh place-items-center overflow-hidden px-4 py-10">
      <Confetti dense />
      <div className="relative w-full max-w-sm">
        <div className="mb-6 flex justify-center">
          <Brand className="scale-125" />
        </div>
        <div className="sticker animate-rise p-6">
          <ForgotForm />
        </div>
      </div>
    </main>
  );
}
