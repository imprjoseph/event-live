import type { EventMode } from "@/db/schema";

/** 畫面調性：研討會用專業風格，尾牙與園遊會用活潑風格 */
export type Tone = "fun" | "pro";
export const toneOf = (mode: EventMode): Tone => (mode === "forum" ? "pro" : "fun");

type Rgb = [number, number, number];
const parse = (hex: string): Rgb => {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  const n = parseInt(m ? m[1] : "1f4e79", 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
const toHex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
const luminance = (c: Rgb) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** 顏色與白色的對比度 */
export const contrastOnWhite = (hex: string) => 1.05 / (luminance(parse(hex)) + 0.05);

const NAVY: Rgb = [16, 28, 44];

/**
 * 專業風格的主色：主辦人選的主題色若太亮，往深藍調深，直到白字清楚可讀（對比至少 6:1）。
 * 選亮粉、亮黃時也不會變成看不清楚的按鈕。
 */
export function proAccent(theme: string): string {
  const base = parse(theme);
  for (let k = 0; k <= 1; k += 0.05) {
    const hex = toHex(base.map((v, i) => v + (NAVY[i] - v) * k) as Rgb);
    if (contrastOnWhite(hex) >= 6) return hex;
  }
  return toHex(NAVY);
}
