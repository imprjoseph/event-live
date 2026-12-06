/** 資料保留規則（純函式，前後端與測試共用） */

export const RETENTION_CHOICES = [30, 90, 180, 365] as const;
export const DEFAULT_RETENTION_DAYS = 90;
/** 自動清除前幾天在後台提醒 */
export const WARN_DAYS = 7;
/** 系統層級資料（登入紀錄 IP、失敗登入的 Email）保留天數 */
export const SYSTEM_LOG_DAYS = 90;

const DAY = 86400_000;

export type RetentionStatus =
  | { kind: "done"; at: Date }
  | { kind: "no_end" }
  | { kind: "scheduled"; at: Date; daysLeft: number; warn: boolean }
  | { kind: "due"; at: Date };

type EventLike = { endsAt: Date | null; retentionDays: number; anonymizedAt: Date | null };

/** 預定清除時間 = 活動結束時間 + 保留天數；沒有設定結束時間的活動不會自動清除 */
export function purgeAt(e: Pick<EventLike, "endsAt" | "retentionDays">): Date | null {
  return e.endsAt ? new Date(e.endsAt.getTime() + e.retentionDays * DAY) : null;
}

export function retentionStatus(e: EventLike, now: Date): RetentionStatus {
  if (e.anonymizedAt) return { kind: "done", at: e.anonymizedAt };
  const at = purgeAt(e);
  if (!at) return { kind: "no_end" };
  const ms = at.getTime() - now.getTime();
  if (ms <= 0) return { kind: "due", at };
  const daysLeft = Math.ceil(ms / DAY);
  return { kind: "scheduled", at, daysLeft, warn: daysLeft <= WARN_DAYS };
}
