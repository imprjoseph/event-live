"use client";

export { AutoRefresh } from "@/components/auto-refresh";

/** 送出前先確認的按鈕（用於刪除等不可復原的操作） */
export function ConfirmSubmit({ message, children, className }: { message: string; children: React.ReactNode; className?: string }) {
  return (
    <button
      type="submit"
      className={className}
      onClick={(e) => {
        if (!confirm(message)) e.preventDefault();
      }}
    >
      {children}
    </button>
  );
}
