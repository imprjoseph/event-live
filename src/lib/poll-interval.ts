import type { Scene } from "@/db/schema";

/**
 * 手機輪詢間隔（毫秒）。互動進行中（投票、問答、抽獎、排行榜）維持短間隔，
 * 待機、簽到牆、攤位榜時拉長，減少請求數（Vercel 依請求數計費／計額度）。
 */
export const POLL_MS = {
  /** 首頁 LIVE 橫幅 */
  home: { hot: 3_000, idle: 10_000 },
  /** 問答頁：出題時要立刻看到題目（速度加成以伺服器出題時間計算） */
  quiz: { hot: 1_500, idle: 6_000 },
  /** 投票頁：有開放中的投票時抓完整資料（含即時票數），否則只輕量檢查版本號 */
  poll: { hot: 4_000, idle: 6_000 },
} as const;

/** 會讓手機需要即時反應的場景 */
export function isHotScene(scene: Pick<Scene, "type"> | null | undefined): boolean {
  return !!scene && (scene.type === "poll" || scene.type === "quiz" || scene.type === "draw" || scene.type === "leaderboard");
}

/** 加上 ±10% 隨機抖動，避免大量手機在同一瞬間送出請求 */
export function jitter(ms: number, rand: () => number = Math.random): number {
  return Math.round(ms * (0.9 + rand() * 0.2));
}
