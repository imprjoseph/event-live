import Link from "next/link";
import { Brand } from "@/components/ui";
import { requireAdminPage } from "@/lib/auth";
import { logoutAction } from "../actions";

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdminPage();
  return (
    <div className="bg-dots min-h-dvh print:bg-none print:bg-white">
      <header className="sticky top-0 z-20 border-b-[2.5px] print:hidden border-ink bg-cream/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
          <Link href="/admin" className="focus-ring rounded-xl">
            <Brand />
          </Link>
          <div className="flex items-center gap-3">
            <Link href="/admin/account" aria-label="我的帳號" className="focus-ring rounded-lg text-sm font-bold text-ink-soft hover:text-ink">
              👋 <span className="hidden sm:inline">{admin.name}</span>
            </Link>
            <form action={logoutAction}>
              <button className="btn bg-white !min-h-9 !px-4 !text-sm" type="submit">
                登出
              </button>
            </form>
          </div>
        </div>
      </header>
      <div className="mx-auto max-w-6xl px-4 py-8 print:max-w-none print:p-0">{children}</div>
    </div>
  );
}
