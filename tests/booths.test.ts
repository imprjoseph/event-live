import { describe, expect, it } from "vitest";
import { toCsv } from "@/lib/csv";
import { effectiveGoal } from "@/server/booths";

describe("toCsv", () => {
  it("加上 BOM、CRLF，並正確跳脫逗號與引號", () => {
    const out = toCsv([
      ["攤位", "參觀人數"],
      ['AI "機器人", 體驗', 12],
    ]);
    expect(out.startsWith("﻿")).toBe(true);
    expect(out).toBe('﻿攤位,參觀人數\r\n"AI ""機器人"", 體驗",12\r\n');
  });

  it("防止 Excel 公式注入", () => {
    const out = toCsv([["=HYPERLINK(\"x\")", "+1", "-2", "@cmd", 5, -3]]);
    expect(out).toContain(`"'=HYPERLINK(""x"")"`);
    expect(out).toContain("'+1,'-2,'@cmd,5,-3");
  });
});

describe("effectiveGoal", () => {
  it("攤位數少於設定章數時以攤位數為準", () => {
    expect(effectiveGoal(5, 3)).toBe(3);
    expect(effectiveGoal(3, 8)).toBe(3);
    expect(effectiveGoal(3, 0)).toBe(3);
  });
});
