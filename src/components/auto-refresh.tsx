"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** 定時重新整理伺服器資料（頁面在背景時暫停） */
export function AutoRefresh({ seconds = 10 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return null;
}

