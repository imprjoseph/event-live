import type { EventMode, EventModules } from "@/db/schema";

/** 模組開關（前後端共用）。攤位集章存在 events.booths_enabled，其餘存在 events.modules */
export type ModuleKey = keyof EventModules | "booths";

export const MODULE_DEFAULTS: Record<EventMode, EventModules & { booths: boolean }> = {
  gala: { poll: true, quiz: true, booths: false, draw: true, desk: true },
  forum: { poll: true, quiz: true, booths: false, draw: false, desk: false },
  fair: { poll: false, quiz: false, booths: true, draw: true, desk: true },
};

export const MODULE_INFO: { key: ModuleKey; emoji: string; title: string; desc: string; soon?: boolean }[] = [
  { key: "poll", emoji: "🗳️", title: "即時投票", desc: "單選、多選、評分，大螢幕即時圖表", soon: true },
  { key: "quiz", emoji: "🧠", title: "搶答問答", desc: "倒數計時、答對又快分數高、排行榜", soon: true },
  { key: "booths", emoji: "🎪", title: "攤位集章", desc: "掃攤位 QR 集章，統計各攤參觀人數" },
  { key: "draw", emoji: "🎁", title: "抽獎", desc: "伺服器公正抽出，大螢幕三種動畫揭曉" },
  { key: "desk", emoji: "📋", title: "現場報到／領獎", desc: "工作人員用平板掃描參加者 QR，核對報到與發獎" },
];

export function boothLabel(mode: EventMode) {
  return mode === "forum" ? "研討會設有展攤" : mode === "fair" ? "攤位集章" : "遊戲攤位集章";
}
