import "server-only";
import { headers } from "next/headers";

/** 對外網址：優先使用 APP_URL，否則以目前請求的 host 推算（方便區網用手機測試） */
export async function baseUrl(): Promise<string> {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || /^\d/.test(host) ? "http" : "https");
  return `${proto}://${host}`;
}

/**
 * 寫進信件的一次性連結專用：正式環境只用設定好的網址，不採用請求的 Host，
 * 避免有人偽造 Host 讓信中的連結指向別的網站。沒有可信任的網址時回傳 null。
 */
export async function mailBaseUrl(): Promise<string | null> {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return process.env.NODE_ENV === "production" ? null : baseUrl();
}
