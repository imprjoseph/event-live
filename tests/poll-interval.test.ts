import { describe, expect, it } from "vitest";
import { POLL_MS, isHotScene, jitter } from "@/lib/poll-interval";

describe("手機輪詢間隔", () => {
  it("互動場景為熱門，待機、簽到牆、攤位榜為閒置", () => {
    expect(isHotScene({ type: "poll" })).toBe(true);
    expect(isHotScene({ type: "quiz" })).toBe(true);
    expect(isHotScene({ type: "draw" })).toBe(true);
    expect(isHotScene({ type: "leaderboard" })).toBe(true);
    expect(isHotScene({ type: "idle" })).toBe(false);
    expect(isHotScene({ type: "checkin" })).toBe(false);
    expect(isHotScene({ type: "stamps" })).toBe(false);
    expect(isHotScene(null)).toBe(false);
  });

  it("抖動在 ±10% 內", () => {
    expect(jitter(10_000, () => 0)).toBe(9_000);
    expect(jitter(10_000, () => 0.5)).toBe(10_000);
    expect(jitter(10_000, () => 0.999999)).toBe(11_000);
  });

  it("閒置間隔比熱門長，問答出題時仍維持 1.5 秒", () => {
    for (const k of ["home", "quiz", "poll"] as const) expect(POLL_MS[k].idle).toBeGreaterThan(POLL_MS[k].hot);
    expect(POLL_MS.quiz.hot).toBe(1_500);
  });
});
