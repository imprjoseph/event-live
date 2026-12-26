import { ROLE_LABEL } from "./roles";

/**
 * 操作紀錄的顯示規則（純函式，前後端與測試共用）：
 * 動作中文名稱、分類篩選，以及把 detail JSON 整理成一句人看得懂的說明。
 * 說明中不顯示完整 Email、雜湊值或內部 ID。
 */

export const AUDIT_ACTION_LABEL: Record<string, string> = {
  "admin.login": "登入後台",
  "admin.login_failed": "登入失敗",
  "event.create": "建立活動",
  "event.update": "修改活動設定",
  "event.retention": "調整資料保留天數",
  "event.anonymize": "清除個資",
  "screen.rotate_token": "重新產生大螢幕連結",
  "scene.change": "切換大螢幕畫面",
  "participant.restore": "參加者恢復身分",
  "poll.create": "新增投票",
  "poll.update": "修改投票",
  "poll.delete": "刪除投票",
  "poll.open": "開始投票",
  "poll.close": "截止投票",
  "poll.reveal": "公布投票結果",
  "poll.reset": "清除投票紀錄",
  "poll.export_csv": "匯出投票結果",
  "quiz.create": "新增題目",
  "quiz.update": "修改題目",
  "quiz.import": "批次匯入題目",
  "quiz.delete": "刪除題目",
  "quiz.open": "出題",
  "quiz.close": "截止作答",
  "quiz.reveal": "公布答案",
  "quiz.reset": "清除單題作答",
  "quiz.reset_all": "清除全部問答成績",
  "quiz.export_csv": "匯出問答排行榜",
  "booth.create": "新增攤位",
  "booth.update": "修改攤位",
  "booth.delete": "刪除攤位",
  "booth.rotate_code": "更換攤位驗證碼",
  "booth.staff_link_reset": "重新產生攤位工作人員連結",
  "booth.staff_stamp": "工作人員代為集章",
  "booth.export_csv": "匯出攤位統計",
  "prize.create": "新增獎項",
  "prize.update": "修改獎項",
  "prize.delete": "刪除獎項",
  "draw.run": "抽獎",
  "draw.revoke": "取消得獎資格",
  "draw.promote_backup": "備取遞補",
  "draw.export_csv": "匯出抽獎報表",
  "desk.verify": "現場核對報到",
  "desk.claim": "領取獎品",
  "desk.checkin_from_registration": "以報名資料代為簽到",
  "onsite.set_mode": "切換報到碼模式",
  "onsite.regenerate_code": "更換報到碼",
  "onsite.export_csv": "匯出出席名單",
  "reg.settings": "修改報名與提醒設定",
  "reg.sync": "同步報名名單",
  "reg.import_csv": "匯入報名名單",
  "reg.delete": "刪除報名資料",
  "reg.regenerate_token": "重新產生同步金鑰",
  "reg.reset_reminder": "重設提醒信狀態",
  "reg.send_reminders": "寄送提醒信",
  "reg.test_mail": "寄送測試信",
  "audit.export_csv": "匯出操作紀錄",
  "member.add": "加入成員",
  "member.invite": "邀請成員",
  "member.invite_revoke": "取消邀請",
  "member.invite_accept": "接受邀請",
  "member.role": "調整成員角色",
  "member.remove": "移除成員",
  "account.disable": "停用帳號",
  "account.enable": "啟用帳號",
  "account.reset_link": "產生重設密碼連結",
  "account.reset_mail": "寄出忘記密碼信",
  "account.reset_mail_failed": "忘記密碼信寄送失敗",
  "account.password_reset": "以連結重設密碼",
  "account.password_change": "變更密碼",
};

export const AUDIT_CATEGORIES = {
  all: { label: "全部", prefixes: [] },
  event: { label: "活動與大螢幕", prefixes: ["event.", "screen.", "scene."] },
  poll: { label: "投票", prefixes: ["poll."] },
  quiz: { label: "問答", prefixes: ["quiz."] },
  booth: { label: "攤位", prefixes: ["booth."] },
  draw: { label: "抽獎", prefixes: ["prize.", "draw."] },
  desk: { label: "報到與領獎", prefixes: ["desk.", "onsite.", "participant."] },
  reg: { label: "報名與提醒", prefixes: ["reg."] },
  member: { label: "成員與權限", prefixes: ["member."] },
  export: { label: "資料匯出", prefixes: [] },
} as const satisfies Record<string, { label: string; prefixes: readonly string[] }>;

export type AuditCategory = keyof typeof AUDIT_CATEGORIES;

export function isAuditCategory(v: unknown): v is AuditCategory {
  return typeof v === "string" && Object.hasOwn(AUDIT_CATEGORIES, v);
}

export const ACTOR_LABEL = { admin: "管理員", staff: "工作人員", participant: "參加者", system: "系統" } as const;

export function actionLabel(action: string) {
  return AUDIT_ACTION_LABEL[action] ?? action;
}

/** 隱藏 Email 中段：alice@example.com → al***@example.com */
export function maskEmail(s: string) {
  return s.replace(/([^\s@]{1,2})[^\s@]*@([^\s@]+)/g, "$1***@$2");
}

/** 遮蔽 IP 最後一段，紀錄頁只需看出來源網段 */
export function maskIp(ip: string | null | undefined) {
  if (!ip) return "";
  if (ip === "local" || ip === "::1" || ip === "127.0.0.1" || ip === "::ffff:127.0.0.1") return "本機";
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return ip.replace(/\.\d+$/, ".*");
  if (ip.includes(":")) return ip.split(":").slice(0, 3).join(":") + ":*";
  return ip;
}

const SCENE_LABEL: Record<string, string> = {
  idle: "待機畫面",
  checkin: "簽到頭像牆",
  poll: "投票",
  quiz: "問答",
  leaderboard: "問答排行榜",
  stamps: "攤位人氣榜",
  draw: "抽獎",
};

const FIELD_LABEL: Record<string, string> = {
  name: "名稱",
  tagline: "副標",
  code: "網址代碼",
  mode: "活動類型",
  venue: "地點",
  startsAt: "開始時間",
  endsAt: "結束時間",
  themeColor: "主題色",
  logoUrl: "Logo",
  stampGoal: "集章目標",
  boothsEnabled: "攤位集章",
  modules: "活動模組",
  accessPasswordHash: "進入密碼",
  status: "狀態",
  checkinFields: "簽到欄位",
  updatedAt: "",
};

/** 由頁面先查好的 ID → 顯示名稱（參加者、題目、投票、獎項、攤位） */
export type AuditNames = Map<string, string>;

const role = (r: unknown) => (typeof r === "string" && Object.hasOwn(ROLE_LABEL, r) ? ROLE_LABEL[r as keyof typeof ROLE_LABEL] : undefined);
const quote = (s: unknown) => `「${String(s).slice(0, 40)}」`;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** 將 detail 整理成一句說明；遇到未知欄位只顯示簡單的數字與文字，略過 ID 與雜湊 */
export function describeAudit(action: string, detail: Record<string, unknown>, names: AuditNames = new Map()): string {
  const d = detail ?? {};
  const name = (id: unknown) => (typeof id === "string" ? names.get(id) : undefined);
  const parts: string[] = [];

  const subject =
    d.title ?? d.prompt ?? d.prize ?? (action.startsWith("booth.") || action.startsWith("prize.") ? d.name : undefined) ??
    name(d.pollId) ?? name(d.questionId) ?? name(d.prizeId) ?? name(d.boothId);
  if (subject) parts.push(quote(subject));

  switch (action) {
    case "scene.change": {
      const s = (d.scene ?? {}) as Record<string, unknown>;
      const t = typeof s.type === "string" ? s.type : "";
      const target = name(s.pollId) ?? name(s.questionId) ?? name(s.prizeId);
      return `${SCENE_LABEL[t] ?? t}${target ? ` ${quote(target)}` : ""}`;
    }
    case "event.update": {
      const f = Array.isArray(d.fields) ? d.fields.map((k) => FIELD_LABEL[String(k)] ?? String(k)).filter(Boolean) : [];
      return f.length ? `修改：${f.join("、")}` : "";
    }
    case "event.retention":
      return `活動結束後 ${num(d.from) ?? "?"} 天 → ${num(d.to) ?? "?"} 天`;
    case "event.anonymize":
      return `${d.auto ? "到期自動清除" : "手動清除"}・${num(d.participants) ?? 0} 位參與者、${num(d.registrations) ?? 0} 筆報名資料`;
    case "event.create":
      return d.code ? `網址代碼 /${d.code}` : "";
    case "draw.run": {
      const w = Array.isArray(d.winners) ? d.winners.length : 0;
      const b = Array.isArray(d.backups) ? d.backups.length : 0;
      parts.push(`資格 ${num(d.poolSize) ?? "?"} 人，抽出正取 ${w} 位${b ? `、備取 ${b} 位` : ""}`);
      return parts.join(" ");
    }
    case "onsite.set_mode":
      return d.rotating ? "改為每分鐘更換" : "改為固定報到碼";
    case "admin.login_failed":
      return typeof d.email === "string" ? `帳號 ${maskEmail(d.email)}${d.disabled ? "（已停用）" : ""}` : "";
    case "member.add":
    case "member.remove":
      return [d.name, role(d.role)].filter(Boolean).join("・");
    case "member.invite":
    case "member.invite_revoke":
      return maskEmail([d.email, role(d.role)].filter(Boolean).join("・"));
    case "member.invite_accept":
      return [role(d.role), d.existing ? "使用既有帳號" : "建立新帳號"].filter(Boolean).join("・");
    case "member.role":
      return `${d.name ?? ""} ${role(d.from) ?? "?"} → ${role(d.to) ?? "?"}`.trim();
    case "account.disable":
    case "account.enable":
    case "account.reset_link":
    case "account.reset_mail":
    case "account.reset_mail_failed":
      return typeof d.name === "string" ? d.name : "";
    case "quiz.import":
      return `${num(d.count) ?? 0} 題`;
    case "reg.settings": {
      const s = { off: "不寄提醒", d1: "前一天寄提醒", d2: "前兩天寄提醒" }[String(d.schedule)] ?? "";
      return [s, d.requireRoster ? "限名單內簽到" : "開放自由簽到"].filter(Boolean).join("・");
    }
  }

  const who = name(d.participantId);
  if (who) parts.push(who);
  if (d.via) {
    const via: Record<string, string> =
      action === "booth.staff_stamp"
        ? { scan: "掃描集章 QR", search: "手動查詢" }
        : { ticket: "掃描報到 QR", scan: "掃描通行 QR", manual: "手動核對", registration: "報名資料" };
    parts.push(via[String(d.via)] ?? String(d.via));
  }
  if (num(d.seconds)) parts.push(`${d.seconds} 秒`);
  if (d.show) parts.push("同步上大螢幕");
  if (d.reason) parts.push(`原因：${String(d.reason).slice(0, 80)}`);
  if (d.rescored) parts.push("已重新計分");
  const counts: [string, string][] = [
    ["votes", "票"],
    ["answers", "筆作答"],
    ["players", "人上榜"],
    ["polls", "題投票"],
    ["booths", "個攤位"],
    ["rows", "筆資料"],
    ["inserted", "筆新增"],
    ["updated", "筆更新"],
    ["errors", "列錯誤"],
    ["sent", "封寄出"],
    ["failed", "封失敗"],
    ["remaining", "封待寄"],
  ];
  for (const [k, unit] of counts) {
    const n = num(d[k]);
    if (n !== null && (n > 0 || k === "votes" || k === "answers" || k === "rows")) parts.push(`${n} ${unit}`);
  }
  return maskEmail(parts.join("・"));
}

/** 從 detail 收集需要查名稱的 ID */
export function auditIds(detail: Record<string, unknown>): string[] {
  const out: string[] = [];
  const scene = (detail?.scene ?? {}) as Record<string, unknown>;
  for (const v of [detail?.participantId, detail?.pollId, detail?.questionId, detail?.prizeId, detail?.boothId, scene.pollId, scene.questionId, scene.prizeId]) {
    if (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v)) out.push(v);
  }
  return out;
}

/** 分頁游標：建立時間（毫秒）+ id，避免同一毫秒的紀錄被跳過 */
export function encodeCursor(at: Date, id: string) {
  return `${at.getTime()}_${id}`;
}

export function decodeCursor(s: string | null | undefined): { at: Date; id: string } | null {
  const m = typeof s === "string" ? s.match(/^(\d{10,16})_([0-9a-f-]{36})$/i) : null;
  return m ? { at: new Date(Number(m[1])), id: m[2] } : null;
}
