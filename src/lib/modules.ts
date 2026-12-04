import type { EventMode, EventModules } from "@/db/schema";

/** 模組開關（前後端共用）。攤位集章存在 events.booths_enabled，其餘存在 events.modules */
export type ModuleKey = keyof EventModules | "booths";

export const MODULE_DEFAULTS: Record<EventMode, Required<EventModules> & { booths: boolean }> = {
  gala: { poll: true, quiz: true, booths: false, draw: true, desk: true, onsite: false, reg: false },
  forum: { poll: true, quiz: true, booths: false, draw: false, desk: true, onsite: true, reg: true },
  fair: { poll: false, quiz: false, booths: true, draw: true, desk: true, onsite: false, reg: false },
};

export const MODULE_INFO: { key: ModuleKey; emoji: string; title: string; desc: string; soon?: boolean }[] = [
  { key: "poll", emoji: "🗳️", title: "即時投票", desc: "單選、多選、評分，大螢幕即時圖表", soon: true },
  { key: "quiz", emoji: "🧠", title: "搶答問答", desc: "倒數計時、答對又快分數高、排行榜", soon: true },
  { key: "booths", emoji: "🎪", title: "攤位集章", desc: "掃攤位 QR 集章，統計各攤參觀人數" },
  { key: "draw", emoji: "🎁", title: "抽獎", desc: "伺服器公正抽出，大螢幕三種動畫揭曉" },
  { key: "onsite", emoji: "📍", title: "現場自助報到", desc: "掃現場 QR、輸入報到碼即完成報到，不需排隊" },
  { key: "reg", emoji: "📝", title: "報名名單與會前提醒", desc: "同步 Google 試算表報名資料，寄送附個人 QR 的提醒信" },
  { key: "desk", emoji: "📋", title: "現場報到／領獎", desc: "工作人員用平板掃描來賓的個人 QR，完成報到與發獎" },
];

export function boothLabel(mode: EventMode) {
  return mode === "forum" ? "研討會設有展攤" : mode === "fair" ? "攤位集章" : "遊戲攤位集章";
}

/** 是否有任何「現場報到」方式（工作人員掃碼或自助報到） */
export function hasOnsiteCheckin(modules: EventModules) {
  return !!(modules.desk || modules.onsite);
}
