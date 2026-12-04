import type { Scene } from "@/db/schema";

/** 即時事件格式：{ type, v, ts, payload }。v 為 event_state 版本號（0 = 未遞增） */
export type RealtimeMessage =
  | Msg<"hello", { serverTime: number }>
  | Msg<"scene.changed", { scene: Scene }>
  | Msg<"checkin.created", { participant: WallParticipant; count: number }>
  | Msg<"event.updated", Record<string, never>>
  | Msg<"poll.tally", { pollId: string }>
  | Msg<"quiz.updated", { questionId: string }>
  | Msg<"leaderboard.updated", Record<string, never>>
  | Msg<"stamp.awarded", { boothId: string; completed: boolean }>
  | Msg<"draw.result", { prizeId: string; drawId: string }>
  | Msg<"draw.revoked", { prizeId: string }>
  | Msg<"onsite.verified", { count: number }>;

type Msg<T extends string, P> = { type: T; v: number; ts: number; payload: P };

export type WallParticipant = { id: string; name: string; avatar: string; at: number };
