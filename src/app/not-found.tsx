import Link from "next/link";

export default function NotFound() {
  return (
    <main className="bg-dots grid min-h-dvh place-items-center px-4 text-center">
      <div className="sticker max-w-sm p-8">
        <p className="animate-wiggle text-6xl">🙈</p>
        <h1 className="mt-4 text-2xl font-black">找不到這個頁面</h1>
        <p className="mt-2 font-semibold text-ink-soft">請確認 QR Code 或網址是否正確</p>
        <Link href="/" className="btn mt-6 bg-pink text-white">
          回首頁
        </Link>
      </div>
    </main>
  );
}
