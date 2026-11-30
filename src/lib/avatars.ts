/** 預設頭像：不收集照片，只提供可愛的動物頭像 + 底色 */
export const AVATARS = [
  "🐶", "🐱", "🦊", "🐼", "🐨", "🐯", "🦁", "🐸",
  "🐵", "🐧", "🐰", "🐹", "🐻", "🐮", "🐷", "🦄",
  "🐙", "🐳", "🦖", "🐥", "🦉", "🐝", "🦔", "🐢",
] as const;

export const AVATAR_BG = ["#ffd6de", "#ffe7a8", "#c9f2e4", "#d6e4ff", "#eadcff", "#ffdcc2"] as const;

export function avatarBg(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_BG[h % AVATAR_BG.length];
}

export function isValidAvatar(a: string): boolean {
  return (AVATARS as readonly string[]).includes(a);
}
