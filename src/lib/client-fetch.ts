"use client";

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };

const tokenKey = (code: string) => `hilive:token:${code}`;

export function saveToken(code: string, token: string) {
  try {
    localStorage.setItem(tokenKey(code), token);
  } catch {}
}

export function loadToken(code: string): string | null {
  try {
    return localStorage.getItem(tokenKey(code));
  } catch {
    return null;
  }
}

export function clearToken(code: string) {
  try {
    localStorage.removeItem(tokenKey(code));
  } catch {}
}

/**
 * 手機端 API 呼叫：網路錯誤或 5xx 自動重試（指數退避），4xx 直接回傳錯誤訊息。
 * 寫入 API 在伺服器端皆以唯一約束保證冪等，因此重試不會造成重複資料。
 */
export async function api<T>(
  url: string,
  init: RequestInit & { code?: string; retries?: number } = {},
): Promise<ApiResult<T>> {
  const { code, retries = 3, ...rest } = init;
  const headers = new Headers(rest.headers);
  if (rest.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  if (code) {
    const t = loadToken(code);
    if (t) headers.set("x-participant-token", t);
  }
  let lastErr = "網路不穩，請稍後再試";
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { ...rest, headers, cache: "no-store" });
      if (res.status >= 500 && attempt < retries) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as ApiResult<T>;
      return json;
    } catch (e) {
      lastErr = typeof navigator !== "undefined" && !navigator.onLine ? "目前離線中，連上網路後會自動重試" : "網路不穩，請稍後再試";
      if (attempt < retries) await new Promise((r) => setTimeout(r, 400 * 2 ** attempt + Math.random() * 200));
      else console.warn(e);
    }
  }
  return { ok: false, error: { code: "network", message: lastErr } };
}
