import { describe, expect, it } from "vitest";
import { contrastOnWhite, proAccent, toneOf } from "@/lib/tone";

describe("畫面調性", () => {
  it("只有研討會使用專業風格", () => {
    expect([toneOf("forum"), toneOf("gala"), toneOf("fair")]).toEqual(["pro", "fun", "fun"]);
  });

  it("任何主題色調整後，白字都清楚可讀", () => {
    for (const c of ["#ffffff", "#ffc93c", "#ff5a7a", "#1fbf9a", "#4d8dff", "#000000", "壞掉的值"]) expect(contrastOnWhite(proAccent(c))).toBeGreaterThanOrEqual(6);
  });

  it("本來就夠深的顏色維持不變", () => {
    expect(proAccent("#1f4e79")).toBe("#1f4e79");
  });
});
