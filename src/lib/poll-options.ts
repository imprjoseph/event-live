/** 「🍕 披薩」這種以表情符號開頭的選項，拆成圖示與文字 */
export function parseOptionLine(line: string): { emoji: string | null; label: string } {
  const m = /^(\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}|️?⃣)*)\s*(.+)$/u.exec(line.trim());
  return m ? { emoji: m[1], label: m[2].trim() } : { emoji: null, label: line.trim() };
}

/** 編輯表單用：把選項還原成一行一個的文字 */
export function optionLines(options: { emoji: string | null; label: string }[]) {
  return options.map((o) => (o.emoji ? `${o.emoji} ${o.label}` : o.label)).join("\n");
}
