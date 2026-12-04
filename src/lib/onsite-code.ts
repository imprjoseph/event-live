import { randomInt } from "node:crypto";
import { hmac, safeEqual } from "./crypto";

/** 動態報到碼每幾秒更換一次 */
export const ONSITE_WINDOW_SEC = 60;

export type OnsiteSource = { id: string; onsiteCode: string | null; onsiteRotating: boolean };

export function newOnsiteCode(): string {
  return String(randomInt(0, 10_000)).padStart(4, "0");
}

/** 動態碼：由伺服器密鑰、活動 ID、種子碼與時間窗計算，換掉種子碼即可讓所有動態碼失效 */
export function rotatingCode(eventId: string, seed: string, window: number): string {
  const n = Buffer.from(hmac(`onsite:${eventId}:${seed}:${window}`), "base64url").readUInt32BE(0);
  return String(n % 10_000).padStart(4, "0");
}

const windowOf = (now: number) => Math.floor(now / 1000 / ONSITE_WINDOW_SEC);

/** 目前應顯示的報到碼；固定碼的 expiresAt 為 null */
export function currentOnsiteCode(ev: OnsiteSource, now = Date.now()): { code: string; expiresAt: number | null } | null {
  if (!ev.onsiteCode) return null;
  if (!ev.onsiteRotating) return { code: ev.onsiteCode, expiresAt: null };
  const w = windowOf(now);
  return { code: rotatingCode(ev.id, ev.onsiteCode, w), expiresAt: (w + 1) * ONSITE_WINDOW_SEC * 1000 };
}

/** 驗證報到碼。動態碼另接受上一個時間窗，避免剛好換碼時輸入失敗（最長有效約 2 分鐘） */
export function checkOnsiteCode(ev: OnsiteSource, input: string, now = Date.now()): boolean {
  if (!ev.onsiteCode || !/^\d{4}$/.test(input)) return false;
  if (!ev.onsiteRotating) return safeEqual(input, ev.onsiteCode);
  const w = windowOf(now);
  // 兩個都算，避免以回應時間推測哪個時間窗命中
  const a = safeEqual(input, rotatingCode(ev.id, ev.onsiteCode, w));
  const b = safeEqual(input, rotatingCode(ev.id, ev.onsiteCode, w - 1));
  return a || b;
}
