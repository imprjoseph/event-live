import type { ReactNode } from "react";

const PATHS = {
  pin: "M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Z M12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
  calendar: "M4 6.5h16v14H4z M4 11h16 M8 3.5v5 M16 3.5v5",
  home: "M4 11.5 12 4l8 7.5 M6 10v10h12V10 M10 20v-6h4v6",
  vote: "M5 20V11 M12 20V4 M19 20v-6 M3 20h18",
  quiz: "M9 9a3 3 0 1 1 4.2 2.8c-.8.4-1.2 1-1.2 1.9v.3 M12 17.2v.1 M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z",
  stamp: "M4 5h7v7H4z M13 5h7v7h-7z M4 14h7v6H4z M14.5 17l2 2 3.5-4",
  gift: "M4 10h16v10H4z M3 6.5h18V10H3z M12 6.5V20 M12 6.5S11 3 8.8 3a1.8 1.8 0 0 0 0 3.5H12Zm0 0S13 3 15.2 3a1.8 1.8 0 0 1 0 3.5H12Z",
  check: "m5 12.5 4.5 4.5L19 7.5",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M12 7.5V12l3 2",
  phone: "M7 3h10v18H7z M11 18h2",
  qr: "M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h2.5v2.5H14z M17.5 17.5H20V20h-2.5z",
  trophy: "M8 4h8v5a4 4 0 0 1-8 0V4Z M8 5.5H4.5c0 3 1 4.5 3.7 4.5 M16 5.5h3.5c0 3-1 4.5-3.7 4.5 M12 13v4 M8 20h8 M9.5 17h5v3h-5z",
  star: "m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1.1 5.9L12 16.9l-5.3 2.8 1.1-5.9L3.5 9.7l5.9-.8L12 3.5Z",
  screen: "M3 5h18v11H3z M9 20h6 M12 16v4",
  wifi: "M3 9a13 13 0 0 1 18 0 M6 12.5a8.5 8.5 0 0 1 12 0 M9 16a4.2 4.2 0 0 1 6 0 M12 19.5v.1",
  chevron: "m9 5 7 7-7 7",
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = "1.15em", filled, className }: { name: IconName; size?: number | string; filled?: boolean; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={`inline-block shrink-0 align-[-0.18em] ${className ?? ""}`}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

/** 活潑風格的表情符號：專業風格會隱藏，有指定 i 時改顯示線條圖示（由 CSS 切換，伺服器與瀏覽器元件都能用） */
export function E({ i, children }: { i?: IconName; children: ReactNode }) {
  return (
    <>
      <span className="emo">{children}</span>
      {i && (
        <span className="ico">
          <Icon name={i} />
        </span>
      )}
    </>
  );
}
