import {
  pgTable,
  uuid,
  text,
  timestamp,
  integer,
  boolean,
  jsonb,
  primaryKey,
  uniqueIndex,
  index,
  bigserial,
} from "drizzle-orm/pg-core";

/* ------------------------------------------------------------------ */
/* 型別                                                                */
/* ------------------------------------------------------------------ */

export type EventMode = "gala" | "forum" | "fair";
export type MemberRole = "owner" | "admin" | "host" | "staff";

/** 可選模組：每個活動各自開關（攤位集章使用 events.booths_enabled） */
export type EventModules = {
  poll: boolean;
  quiz: boolean;
  draw: boolean;
  desk: boolean;
  /** 現場自助報到：掃現場 QR + 輸入報到碼。舊資料可能沒有這個鍵，視為 false */
  onsite?: boolean;
  /** 報名名單（Google 試算表／CSV 匯入）與會前提醒 Email */
  reg?: boolean;
};
export type DrawAnimation = "box" | "balls" | "slot";
export type PrizePool = "all" | "verified" | "stamps";

/** 簽到欄位設定。identity=true 的欄位組合用於防止重複簽到 */
export type CheckinField = {
  key: string;
  label: string;
  type: "text" | "email" | "tel";
  required: boolean;
  identity?: boolean;
  placeholder?: string;
};

/** 大螢幕／手機目前場景 */
export type Scene =
  | { type: "idle" }
  | { type: "checkin" }
  | { type: "poll"; pollId: string }
  | { type: "quiz"; questionId: string }
  | { type: "leaderboard" }
  | { type: "stamps" }
  | { type: "draw"; prizeId: string };

/* ------------------------------------------------------------------ */
/* 後台帳號                                                            */
/* ------------------------------------------------------------------ */

export const adminUsers = pgTable("admin_users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  isSuperAdmin: boolean("is_super_admin").notNull().default(false),
  /** 停用時間；停用後無法登入，既有登入狀態立即失效 */
  disabledAt: timestamp("disabled_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const adminSessions = pgTable(
  "admin_sessions",
  {
    /** sha256(token)，原始 token 只存在 httpOnly cookie */
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => adminUsers.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("admin_sessions_user_idx").on(t.userId)],
);

/* ------------------------------------------------------------------ */
/* 活動                                                                */
/* ------------------------------------------------------------------ */

export const events = pgTable("events", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** 短代碼，出現在網址 /e/{code} */
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  tagline: text("tagline").notNull().default(""),
  mode: text("mode").$type<EventMode>().notNull().default("gala"),
  venue: text("venue").notNull().default(""),
  startsAt: timestamp("starts_at", { withTimezone: true }),
  endsAt: timestamp("ends_at", { withTimezone: true }),
  themeColor: text("theme_color").notNull().default("#ff5a7a"),
  logoUrl: text("logo_url"),
  coverUrl: text("cover_url"),
  /** 進入密碼（bcrypt），null 代表公開 */
  accessPasswordHash: text("access_password_hash"),
  checkinFields: jsonb("checkin_fields").$type<CheckinField[]>().notNull(),
  requireRoster: boolean("require_roster").notNull().default(false),
  /** 是否開放攤位集章（園遊會預設開啟；研討會有展攤時開啟） */
  boothsEnabled: boolean("booths_enabled").notNull().default(false),
  /** 投票、問答、抽獎、現場報到/領獎是否啟用 */
  modules: jsonb("modules").$type<EventModules>().notNull().default({ poll: true, quiz: true, draw: true, desk: false }),
  /** 現場自助報到碼的種子（4 位數）。固定模式時就是報到碼；動態模式時用來衍生每分鐘更換的碼 */
  onsiteCode: text("onsite_code"),
  /** true = 報到碼每 60 秒更換（只顯示在大螢幕／看板，防止場外轉傳） */
  onsiteRotating: boolean("onsite_rotating").notNull().default(false),
  /** 報名資料同步（Google 試算表 Apps Script）用的 Bearer token */
  regToken: text("reg_token"),
  regSyncedAt: timestamp("reg_synced_at", { withTimezone: true }),
  /** 會前提醒：off／d1（前一天早上 9 點）／d2（前兩天早上 9 點），以及附加訊息 */
  reminderSchedule: text("reminder_schedule").$type<"off" | "d1" | "d2">().notNull().default("off"),
  reminderNote: text("reminder_note").notNull().default(""),
  reminderRunAt: timestamp("reminder_run_at", { withTimezone: true }),
  /** 集滿幾章取得抽獎資格 */
  stampGoal: integer("stamp_goal").notNull().default(3),
  /** 大螢幕唯讀 token */
  screenToken: text("screen_token").notNull(),
  status: text("status").$type<"draft" | "live" | "ended">().notNull().default("live"),
  /** 資料保留：活動結束（ends_at）後幾天自動清除個資，只保留統計 */
  retentionDays: integer("retention_days").notNull().default(90),
  /** 個資清除時間；清除後不再接受簽到與報名匯入 */
  anonymizedAt: timestamp("anonymized_at", { withTimezone: true }),
  createdBy: uuid("created_by").references(() => adminUsers.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const eventMembers = pgTable(
  "event_members",
  {
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => adminUsers.id, { onDelete: "cascade" }),
    role: text("role").$type<MemberRole>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.userId] })],
);

/**
 * 一次性連結：invite = 邀請新帳號加入某活動；reset = 既有帳號的重設密碼連結（系統管理員產生，或本人以「忘記密碼」寄到信箱）。
 * 只存 sha256(token)，原始連結只在建立當下出現一次。72 小時後失效（忘記密碼信為 60 分鐘），使用一次即作廢。
 */
export const adminInvites = pgTable(
  "admin_invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: text("token_hash").notNull().unique(),
    kind: text("kind").$type<"invite" | "reset">().notNull(),
    email: text("email").notNull(),
    eventId: uuid("event_id").references(() => events.id, { onDelete: "cascade" }),
    role: text("role").$type<MemberRole>(),
    userId: uuid("user_id").references(() => adminUsers.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").references(() => adminUsers.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("admin_invites_event_idx").on(t.eventId), index("admin_invites_email_idx").on(t.email)],
);

export const eventState = pgTable("event_state", {
  eventId: uuid("event_id")
    .primaryKey()
    .references(() => events.id, { onDelete: "cascade" }),
  scene: jsonb("scene").$type<Scene>().notNull(),
  /** 任何會影響手機／大螢幕的變動都 +1，前端用來判斷是否需要重抓 */
  version: integer("version").notNull().default(1),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/* 參與者                                                              */
/* ------------------------------------------------------------------ */

export const teams = pgTable("teams", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventId: uuid("event_id")
    .notNull()
    .references(() => events.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  color: text("color").notNull().default("#4d8dff"),
});

export const roster = pgTable(
  "roster",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    identityHash: text("identity_hash").notNull(),
    displayName: text("display_name").notNull(),
    teamId: uuid("team_id").references(() => teams.id, { onDelete: "set null" }),
  },
  (t) => [uniqueIndex("roster_event_identity_uq").on(t.eventId, t.identityHash)],
);

/** 報名名單：從報名系統匯入。報到（自助、掃個人 QR、線上簽到）時建立或連結參與者 */
export const registrations = pgTable(
  "registrations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    /** 與參與者相同算法的身分雜湊，用來比對自助簽到者 */
    identityHash: text("identity_hash").notNull(),
    fields: jsonb("fields").$type<Record<string, string>>().notNull().default({}),
    source: text("source").$type<"sheet" | "csv">().notNull(),
    participantId: uuid("participant_id").references(() => participants.id, { onDelete: "set null" }),
    reminderSentAt: timestamp("reminder_sent_at", { withTimezone: true }),
    reminderClaimedAt: timestamp("reminder_claimed_at", { withTimezone: true }),
    reminderError: text("reminder_error"),
    reminderVia: text("reminder_via"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("registrations_event_identity_uq").on(t.eventId, t.identityHash), index("registrations_participant_idx").on(t.participantId)],
);

export const participants = pgTable(
  "participants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    /** HMAC(identity fields)，用於防重複簽到；不可逆 */
    identityHash: text("identity_hash").notNull(),
    displayName: text("display_name").notNull(),
    avatar: text("avatar").notNull(),
    /** 報到序號（每場活動從 1 起連號，簽到時配發；抽獎、領獎時可用序號核對） */
    seq: integer("seq"),
    /** 其餘簽到欄位（僅後台可見） */
    fields: jsonb("fields").$type<Record<string, string>>().notNull().default({}),
    /** token = id + HMAC(id:version)；version +1 即可讓所有裝置登出 */
    tokenVersion: integer("token_version").notNull().default(1),
    teamId: uuid("team_id").references(() => teams.id, { onDelete: "set null" }),
    checkedInAt: timestamp("checked_in_at", { withTimezone: true }).notNull().defaultNow(),
    /** 工作人員現場核對報到（iPad 掃描）的時間與人員 */
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    verifiedBy: text("verified_by"),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("participants_event_identity_uq").on(t.eventId, t.identityHash),
    uniqueIndex("participants_event_seq_uq").on(t.eventId, t.seq),
    index("participants_event_checkin_idx").on(t.eventId, t.checkedInAt),
  ],
);

/* ------------------------------------------------------------------ */
/* 投票                                                                */
/* ------------------------------------------------------------------ */

export const polls = pgTable("polls", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventId: uuid("event_id")
    .notNull()
    .references(() => events.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  kind: text("kind").$type<"single" | "multi" | "rating">().notNull().default("single"),
  maxChoices: integer("max_choices").notNull().default(1),
  allowChange: boolean("allow_change").notNull().default(false),
  status: text("status").$type<"draft" | "open" | "closed">().notNull().default("draft"),
  resultMode: text("result_mode").$type<"live" | "after_close" | "hidden">().notNull().default("live"),
  chart: text("chart").$type<"bar" | "pie" | "percent">().notNull().default("bar"),
  /** 開始投票的時間（倒數計時用） */
  openedAt: timestamp("opened_at", { withTimezone: true }),
  closesAt: timestamp("closes_at", { withTimezone: true }),
  sort: integer("sort").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("polls_event_idx").on(t.eventId, t.sort)]);

export const pollOptions = pgTable(
  "poll_options",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pollId: uuid("poll_id")
      .notNull()
      .references(() => polls.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    emoji: text("emoji"),
    sort: integer("sort").notNull().default(0),
  },
  (t) => [index("poll_options_poll_idx").on(t.pollId, t.sort)],
);

export const pollVotes = pgTable(
  "poll_votes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pollId: uuid("poll_id")
      .notNull()
      .references(() => polls.id, { onDelete: "cascade" }),
    participantId: uuid("participant_id")
      .notNull()
      .references(() => participants.id, { onDelete: "cascade" }),
    optionIds: jsonb("option_ids").$type<string[]>().notNull().default([]),
    rating: integer("rating"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("poll_votes_one_per_person_uq").on(t.pollId, t.participantId)],
);

/* ------------------------------------------------------------------ */
/* 問答                                                                */
/* ------------------------------------------------------------------ */

export type QuizOption = { id: string; label: string };

export const quizQuestions = pgTable("quiz_questions", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventId: uuid("event_id")
    .notNull()
    .references(() => events.id, { onDelete: "cascade" }),
  prompt: text("prompt").notNull(),
  kind: text("kind").$type<"single" | "multi" | "truefalse">().notNull().default("single"),
  options: jsonb("options").$type<QuizOption[]>().notNull(),
  correct: jsonb("correct").$type<string[]>().notNull(),
  timeLimitSec: integer("time_limit_sec").notNull().default(20),
  points: integer("points").notNull().default(100),
  speedBonus: boolean("speed_bonus").notNull().default(true),
  status: text("status").$type<"draft" | "open" | "closed" | "revealed">().notNull().default("draft"),
  openedAt: timestamp("opened_at", { withTimezone: true }),
  closesAt: timestamp("closes_at", { withTimezone: true }),
  sort: integer("sort").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("quiz_questions_event_idx").on(t.eventId, t.sort)]);

export const quizAnswers = pgTable(
  "quiz_answers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    questionId: uuid("question_id")
      .notNull()
      .references(() => quizQuestions.id, { onDelete: "cascade" }),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    participantId: uuid("participant_id")
      .notNull()
      .references(() => participants.id, { onDelete: "cascade" }),
    choice: jsonb("choice").$type<string[]>().notNull(),
    isCorrect: boolean("is_correct").notNull(),
    score: integer("score").notNull().default(0),
    /** 以伺服器時間計算 */
    elapsedMs: integer("elapsed_ms").notNull(),
    answeredAt: timestamp("answered_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("quiz_answers_one_per_person_uq").on(t.questionId, t.participantId),
    index("quiz_answers_event_idx").on(t.eventId),
  ],
);

/* ------------------------------------------------------------------ */
/* 攤位與集章                                                          */
/* ------------------------------------------------------------------ */

export const booths = pgTable(
  "booths",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    emoji: text("emoji").notNull().default("🎪"),
    /** QR Code 上的公開代碼（不含個資） */
    publicCode: text("public_code").notNull(),
    /** self=掃碼即得、code=需輸入驗證碼、staff=僅工作人員核發 */
    verifyMode: text("verify_mode").$type<"self" | "code" | "staff">().notNull().default("code"),
    verifyCode: text("verify_code").notNull(),
    /** 工作人員連結 = id + HMAC(id:version)；version +1 即可作廢舊連結 */
    staffKeyVersion: integer("staff_key_version").notNull().default(1),
    sort: integer("sort").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("booths_public_code_uq").on(t.publicCode), index("booths_event_idx").on(t.eventId)],
);

export const stamps = pgTable(
  "stamps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    boothId: uuid("booth_id")
      .notNull()
      .references(() => booths.id, { onDelete: "cascade" }),
    participantId: uuid("participant_id")
      .notNull()
      .references(() => participants.id, { onDelete: "cascade" }),
    method: text("method").$type<"self" | "code" | "staff">().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("stamps_one_per_booth_uq").on(t.boothId, t.participantId),
    index("stamps_event_idx").on(t.eventId),
  ],
);

/* ------------------------------------------------------------------ */
/* 抽獎                                                                */
/* ------------------------------------------------------------------ */

export const prizes = pgTable("prizes", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventId: uuid("event_id")
    .notNull()
    .references(() => events.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  emoji: text("emoji").notNull().default("🎁"),
  quantity: integer("quantity").notNull().default(1),
  /** all=所有簽到者、verified=工作人員現場報到者、stamps=集章達標者 */
  pool: text("pool").$type<PrizePool>().notNull().default("all"),
  /** 大螢幕抽獎動畫：box=摸彩箱、balls=彩球機、slot=拉霸機 */
  animation: text("animation").$type<DrawAnimation>().notNull().default("box"),
  allowRepeatWinner: boolean("allow_repeat_winner").notNull().default(false),
  sort: integer("sort").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const draws = pgTable("draws", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventId: uuid("event_id")
    .notNull()
    .references(() => events.id, { onDelete: "cascade" }),
  prizeId: uuid("prize_id")
    .notNull()
    .references(() => prizes.id, { onDelete: "cascade" }),
  operatorId: uuid("operator_id").references(() => adminUsers.id, { onDelete: "set null" }),
  operatorName: text("operator_name").notNull(),
  poolSize: integer("pool_size").notNull(),
  /** sha256(排序後的資格者 id 清單)，供稽核 */
  poolHash: text("pool_hash").notNull(),
  /** 本次抽出的正取與備取人數 */
  winnerCount: integer("winner_count").notNull().default(0),
  backupCount: integer("backup_count").notNull().default(0),
  animation: text("animation").$type<DrawAnimation>().notNull().default("box"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const drawResults = pgTable(
  "draw_results",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    drawId: uuid("draw_id")
      .notNull()
      .references(() => draws.id, { onDelete: "cascade" }),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    prizeId: uuid("prize_id")
      .notNull()
      .references(() => prizes.id, { onDelete: "cascade" }),
    participantId: uuid("participant_id")
      .notNull()
      .references(() => participants.id, { onDelete: "cascade" }),
    status: text("status").$type<"won" | "backup" | "revoked">().notNull(),
    /** 同一次抽獎中的順序（1 起算；備取接在正取之後） */
    rank: integer("rank").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedBy: text("revoked_by"),
    revokeReason: text("revoke_reason"),
    /** 備取遞補為正取的時間 */
    promotedAt: timestamp("promoted_at", { withTimezone: true }),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    claimedBy: text("claimed_by"),
  },
  (t) => [
    index("draw_results_event_idx").on(t.eventId),
    index("draw_results_prize_idx").on(t.prizeId),
    /** 同一獎項同一人只會出現一次（取消資格者也不會再被同一獎項抽中） */
    uniqueIndex("draw_results_prize_participant_uq").on(t.prizeId, t.participantId),
  ],
);

/* ------------------------------------------------------------------ */
/* 稽核與限流                                                          */
/* ------------------------------------------------------------------ */

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id").references(() => events.id, { onDelete: "cascade" }),
    actorType: text("actor_type").$type<"admin" | "participant" | "staff" | "system">().notNull(),
    actorId: text("actor_id"),
    actorName: text("actor_name"),
    action: text("action").notNull(),
    detail: jsonb("detail").$type<Record<string, unknown>>().notNull().default({}),
    ip: text("ip"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_logs_event_idx").on(t.eventId, t.createdAt)],
);

/**
 * 即時事件外送匣：多台伺服器（例如 Vercel）時，publish 寫入這裡，
 * 大螢幕 SSE 依 id 遞增讀取，確保不同 instance 之間不漏訊息。保留約 1 天後由排程清除。
 */
export const realtimeOutbox = pgTable(
  "realtime_outbox",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    msg: jsonb("msg").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("realtime_outbox_event_idx").on(t.eventId, t.id)],
);

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
});
