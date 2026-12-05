/**
 * Demo seed：建立管理員與示範活動 /e/demo。
 *   npm run seed            # 建立（已存在則略過示範活動）
 *   npm run seed -- --reset # 重建示範活動
 * 注意：使用內建 PGlite 時，請先停止 dev server 再執行。
 */
import { config } from "dotenv";
config({ path: ".env.local" });
config();

import { eq } from "drizzle-orm";
import { getDb } from "../src/db";
import { adminUsers, booths, eventMembers, eventState, events, participants, pollOptions, polls, prizes, quizQuestions, registrations, stamps, type CheckinField } from "../src/db/schema";
import { optionId } from "../src/lib/quiz-options";
import bcrypt from "bcryptjs";
import { AVATARS } from "../src/lib/avatars";
import { DEFAULT_CHECKIN_FIELDS } from "../src/lib/checkin-validate";
import { randomCode, randomDigits, randomToken } from "../src/lib/crypto";
import { identityHash } from "../src/lib/identity";
import { newOnsiteCode } from "../src/lib/onsite-code";

const reset = process.argv.includes("--reset");
/** 只重建研討會示範：npm run seed -- --reset-forum */
const resetForum = reset || process.argv.includes("--reset-forum");

const FORUM_FIELDS: CheckinField[] = [
  { key: "name", label: "姓名", type: "text", required: true, identity: true, placeholder: "王小明" },
  { key: "phone", label: "手機號碼", type: "tel", required: true, identity: true, placeholder: "0912345678" },
  { key: "org", label: "服務單位", type: "text", required: false, identity: false, placeholder: "例如：好日子科技" },
  { key: "title", label: "職稱", type: "text", required: false, identity: false, placeholder: "例如：專案經理" },
  { key: "email", label: "Email", type: "email", required: false, identity: false, placeholder: "you@example.com" },
];
const ORGS = ["好日子科技", "晴天資訊", "綠野設計", "星河電子", "海風顧問"];
const TITLES = ["工程師", "專案經理", "設計師", "研究員", "業務經理"];

const NAMES = [
  "陳小安", "林佳穎", "黃志明", "張雅婷", "李冠宇", "王怡君", "吳承恩", "劉家豪",
  "蔡宜蓁", "楊子軒", "許書瑋", "鄭欣怡", "謝宗翰", "郭芷涵", "洪柏翰", "曾詩涵",
  "邱建宏", "廖品妤", "賴俊傑", "周采潔", "徐偉倫", "蘇郁婷", "葉家瑜", "呂冠廷",
  "江思妤", "何承翰", "羅佩珊", "高子晴",
];

async function main() {
  const db = await getDb();

  const email = (process.env.ADMIN_EMAIL ?? "").toLowerCase();
  const password = process.env.ADMIN_PASSWORD ?? "";
  if (!email || password.length < 8) {
    throw new Error("請在 .env.local 設定 ADMIN_EMAIL 與 ADMIN_PASSWORD（至少 8 碼），或先執行 npm run setup");
  }
  let admin = (await db.select().from(adminUsers).where(eq(adminUsers.email, email)).limit(1))[0];
  if (!admin) {
    admin = (
      await db
        .insert(adminUsers)
        .values({ email, name: process.env.ADMIN_NAME ?? "活動管理員", passwordHash: await bcrypt.hash(password, 11), isSuperAdmin: true })
        .returning()
    )[0];
    console.log(`✓ 建立管理員 ${email}`);
  } else {
    console.log(`✓ 管理員 ${email} 已存在`);
  }

  const existing = (await db.select().from(events).where(eq(events.code, "demo")).limit(1))[0];
  if (existing && !reset) {
    console.log("✓ 示範活動 /e/demo 已存在（加 --reset 可重建）");
  } else {
    if (existing) await db.delete(events).where(eq(events.id, existing.id));
    await seedGala(db, admin.id);
  }
  await seedFair(db, admin.id);
  await seedForum(db, admin.id);
  await ensurePrizes(db, "demo", [
    { name: "頭獎 iPhone", emoji: "📱", quantity: 1, pool: "all", animation: "slot", sort: 1 },
    { name: "貳獎 Switch 遊戲機", emoji: "🎮", quantity: 2, pool: "all", animation: "balls", sort: 2 },
    { name: "參獎 百貨禮券", emoji: "🧧", quantity: 5, pool: "all", animation: "box", sort: 3 },
    { name: "現場報到獎 星巴克", emoji: "☕", quantity: 3, pool: "verified", animation: "box", sort: 4 },
  ]);
  await ensurePrizes(db, "fair", [
    { name: "集章大獎 腳踏車", emoji: "🚲", quantity: 1, pool: "stamps", animation: "slot", sort: 1 },
    { name: "集章好禮 藍牙耳機", emoji: "🎧", quantity: 3, pool: "stamps", animation: "balls", sort: 2 },
    { name: "參加獎 小熊玩偶", emoji: "🧸", quantity: 8, pool: "all", animation: "box", sort: 3 },
  ]);
}

type PrizeSeed = Pick<typeof prizes.$inferInsert, "name" | "emoji" | "quantity" | "pool" | "animation" | "sort">;

/** 示範獎項：該活動還沒有任何獎項時才建立 */
async function ensurePrizes(db: Db, code: string, list: PrizeSeed[]) {
  const event = (await db.select().from(events).where(eq(events.code, code)).limit(1))[0];
  if (!event) return;
  const has = await db.select({ id: prizes.id }).from(prizes).where(eq(prizes.eventId, event.id)).limit(1);
  if (has[0]) return;
  await db.insert(prizes).values(list.map((p) => ({ ...p, eventId: event.id })));
  console.log(`✓ 建立 /e/${code} 示範獎項 ${list.length} 個`);
}

type Db = Awaited<ReturnType<typeof getDb>>;

/** 示範問答（準備中，到後台「搶答問答」按出題）。選項開頭「*」為正解 */
async function seedQuiz(db: Db, eventId: string, list: { prompt: string; kind?: "single" | "multi" | "truefalse"; lines: string[] }[]) {
  await db.insert(quizQuestions).values(
    list.map((d, sort) => {
      const kind = d.kind ?? "single";
      const opts = kind === "truefalse" ? d.lines.map((l, i) => ({ id: i === 0 ? "t" : "f", label: l.replace(/^\*\s*/, "") })) : d.lines.map((l) => ({ id: optionId(), label: l.replace(/^\*\s*/, "") }));
      const correct = opts.filter((_, i) => d.lines[i].startsWith("*")).map((o) => o.id);
      return { eventId, prompt: d.prompt, kind, options: opts, correct, timeLimitSec: 20, points: 1000, sort };
    }),
  );
}

async function seedGala(db: Db, adminId: string) {

  const start = new Date();
  start.setHours(18, 30, 0, 0);
  const event = (
    await db
      .insert(events)
      .values({
        code: "demo",
        name: "好日子科技 2026 尾牙",
        tagline: "一起嗨翻今晚！大獎等你帶回家 🎁",
        mode: "gala",
        venue: "星光宴會廳 3F",
        startsAt: start,
        endsAt: new Date(start.getTime() + 4 * 3600_000),
        themeColor: "#ff5a7a",
        checkinFields: DEFAULT_CHECKIN_FIELDS,
        modules: { poll: true, quiz: true, draw: true, desk: true },
        stampGoal: 3,
        screenToken: randomToken(18),
        createdBy: adminId,
      })
      .returning()
  )[0];
  await db.insert(eventMembers).values({ eventId: event.id, userId: adminId, role: "owner" });
  await db.insert(eventState).values({ eventId: event.id, scene: { type: "checkin" } });

  const now = Date.now();
  await db.insert(participants).values(
    NAMES.map((name, i) => {
      const values = { name, employeeId: `D${String(1001 + i)}` };
      return {
        eventId: event.id,
        identityHash: identityHash(event.id, DEFAULT_CHECKIN_FIELDS, values),
        displayName: name.slice(1),
        avatar: AVATARS[i % AVATARS.length],
        fields: values,
        seq: i + 1,
        checkedInAt: new Date(now - (NAMES.length - i) * 47_000),
        lastSeenAt: new Date(now - (NAMES.length - i) * 47_000),
      };
    }),
  );

  await seedQuiz(db, event.id, [
    { prompt: "公司今年的吉祥物是哪一種動物？", lines: ["🐼 熊貓", "* 🦊 狐狸", "🐧 企鵝", "🐨 無尾熊"] },
    { prompt: "尾牙的「牙」原本指的是祭拜土地公的儀式。", kind: "truefalse", lines: ["* ⭕ 對", "❌ 錯"] },
    { prompt: "今晚的抽獎獎品有哪些？（複選）", kind: "multi", lines: ["* 🎮 遊戲主機", "🚗 汽車", "* ✈️ 機票", "* 💵 現金紅包"] },
  ]);
  console.log(`✓ 建立示範活動「${event.name}」與 ${NAMES.length} 位示範參與者`);
  console.log("  手機入口：/e/demo");
  console.log("  大螢幕：請登入後台 → 活動 → 開啟大螢幕");
}

const BOOTHS = [
  { name: "AI 機器人體驗", emoji: "🤖", description: "和機器人比手畫腳" },
  { name: "手作香氛蠟燭", emoji: "🕯️", description: "做一顆帶回家" },
  { name: "飛鏢挑戰", emoji: "🎯", description: "三鏢定勝負" },
  { name: "古早味童玩", emoji: "🪀", description: "陀螺、竹蜻蜓" },
  { name: "珍奶補給站", emoji: "🧋", description: "現搖手搖飲" },
  { name: "親子彩繪", emoji: "🎨", description: "臉部彩繪與塗鴉牆" },
  { name: "綠色植栽", emoji: "🌱", description: "認養一盆小多肉" },
  { name: "拍貼小站", emoji: "📸", description: "拍一張留念" },
];

/** 園遊會示範：/e/fair，含 8 個攤位與部分集章紀錄 */
async function seedFair(db: Db, adminId: string) {
  const existing = (await db.select().from(events).where(eq(events.code, "fair")).limit(1))[0];
  if (existing && !reset) {
    console.log("✓ 園遊會示範活動 /e/fair 已存在（加 --reset 可重建）");
    return;
  }
  if (existing) await db.delete(events).where(eq(events.id, existing.id));
  const start = new Date();
  start.setHours(10, 0, 0, 0);
  const event = (
    await db
      .insert(events)
      .values({
        code: "fair",
        name: "好日子科技 春季家庭日",
        tagline: "逛攤位、集印章、抽大獎！",
        mode: "fair",
        venue: "大佳河濱公園",
        startsAt: start,
        endsAt: new Date(start.getTime() + 6 * 3600_000),
        themeColor: "#1fbf9a",
        checkinFields: DEFAULT_CHECKIN_FIELDS,
        boothsEnabled: true,
        modules: { poll: false, quiz: false, draw: true, desk: true },
        stampGoal: 5,
        screenToken: randomToken(18),
        createdBy: adminId,
      })
      .returning()
  )[0];
  await db.insert(eventMembers).values({ eventId: event.id, userId: adminId, role: "owner" });
  await db.insert(eventState).values({ eventId: event.id, scene: { type: "stamps" } });
  const boothRows = await db
    .insert(booths)
    .values(
      BOOTHS.map((b, i) => ({
        eventId: event.id,
        ...b,
        verifyMode: (i % 3 === 2 ? "code" : "self") as "code" | "self",
        publicCode: randomCode(8),
        verifyCode: randomDigits(4),
        sort: i,
      })),
    )
    .returning({ id: booths.id });
  const people = await db
    .insert(participants)
    .values(
      NAMES.slice(0, 20).map((name, i) => {
        const values = { name, employeeId: `F${2001 + i}` };
        return {
          eventId: event.id,
          identityHash: identityHash(event.id, DEFAULT_CHECKIN_FIELDS, values),
          displayName: name.slice(1),
          avatar: AVATARS[(i * 5) % AVATARS.length],
          fields: values,
          seq: i + 1,
        };
      }),
    )
    .returning({ id: participants.id });
  // 熱門度遞減：前面的攤位比較多人逛
  const rows = people.flatMap((p, pi) =>
    boothRows
      .filter((_, bi) => (pi * 7 + bi * 3) % 10 < 8 - bi)
      .map((b) => ({ eventId: event.id, boothId: b.id, participantId: p.id, method: "self" as const })),
  );
  if (rows.length) await db.insert(stamps).values(rows);
  console.log(`✓ 建立園遊會示範活動「${event.name}」：${BOOTHS.length} 個攤位、20 位參與者、${rows.length} 筆集章`);
  console.log("  手機入口：/e/fair");
}

/** 研討會示範：開啟現場自助報到，部分參與者已報到（自助／櫃台） */
async function seedForum(db: Db, adminId: string) {
  const existing = (await db.select().from(events).where(eq(events.code, "forum")).limit(1))[0];
  if (existing && !resetForum) {
    console.log("✓ 研討會示範活動 /e/forum 已存在（加 --reset-forum 可重建）");
    return;
  }
  if (existing) await db.delete(events).where(eq(events.id, existing.id));
  const start = new Date();
  start.setHours(9, 30, 0, 0);
  const event = (
    await db
      .insert(events)
      .values({
        code: "forum",
        name: "好日子科技 AI 應用研討會",
        tagline: "掃碼輸入報到碼，10 秒完成報到",
        mode: "forum",
        venue: "國際會議廳 B1",
        startsAt: start,
        endsAt: new Date(start.getTime() + 7 * 3600_000),
        themeColor: "#4f7cff",
        checkinFields: FORUM_FIELDS,
        modules: { poll: true, quiz: true, draw: false, desk: true, onsite: true, reg: true },
        onsiteCode: newOnsiteCode(),
        regToken: randomToken(24),
        screenToken: randomToken(18),
        createdBy: adminId,
      })
      .returning()
  )[0];
  await db.insert(eventMembers).values({ eventId: event.id, userId: adminId, role: "owner" });
  await db.insert(eventState).values({ eventId: event.id, scene: { type: "checkin" } });
  const now = Date.now();
  const list = NAMES.slice(0, 16);
  // 示範資料：0900 開頭為測試用號碼，Email 只有部分人填寫；後 8 位只有報名、尚未簽到
  const people: Record<string, string>[] = NAMES.slice(0, 24).map((name, i) => ({
    name,
    phone: `0900${String(100001 + i * 37).slice(-6)}`,
    org: ORGS[i % ORGS.length],
    title: TITLES[(i * 3) % TITLES.length],
    ...(i % 3 === 0 || i >= 16 ? { email: `guest${i + 1}@example.com` } : {}),
  }));
  const inserted = await db
    .insert(participants)
    .values(
      list.map((name, i) => {
      const values = people[i];
      const at = new Date(now - (list.length - i) * 63_000);
      return {
        eventId: event.id,
        identityHash: identityHash(event.id, FORUM_FIELDS, values),
        displayName: name.slice(1),
        avatar: AVATARS[(i + 3) % AVATARS.length],
        fields: values,
        seq: i + 1,
        checkedInAt: at,
        lastSeenAt: at,
        verifiedAt: i < 11 ? at : null,
        verifiedBy: i < 11 ? (i % 4 === 3 ? "示範工作人員" : "自助報到") : null,
      };
      }),
    )
    .returning({ id: participants.id, fields: participants.fields });
  const pidByName = new Map(inserted.map((p) => [p.fields.name, p.id]));
  await db.insert(registrations).values(
    people.map((values, i) => ({
      eventId: event.id,
      identityHash: identityHash(event.id, FORUM_FIELDS, values),
      fields: values,
      source: "csv" as const,
      participantId: pidByName.get(values.name) ?? null,
      reminderSentAt: values.email && i < 16 ? new Date(now - 86_400_000) : null,
      reminderVia: values.email && i < 16 ? "示範" : null,
    })),
  );
  // 示範投票（準備中，到後台「即時投票」按開始）
  const demoPolls = [
    { title: "今天最期待哪一場演講？", kind: "single" as const, chart: "bar" as const, labels: ["🤖 生成式 AI 實戰", "☁️ 雲端成本優化", "🔐 零信任資安", "📊 資料治理"] },
    { title: "你的公司已經在用哪些 AI 工具？", kind: "multi" as const, chart: "pie" as const, maxChoices: 3, labels: ["💬 聊天助理", "🧑‍💻 程式碼助手", "🖼️ 影像生成", "📄 文件摘要", "🚫 還沒開始"] },
    { title: "上午場次整體滿意度", kind: "rating" as const, chart: "bar" as const, labels: [] },
  ];
  for (const [i, d] of demoPolls.entries()) {
    const [p] = await db
      .insert(polls)
      .values({ eventId: event.id, title: d.title, kind: d.kind, chart: d.chart, maxChoices: d.maxChoices ?? 1, sort: i })
      .returning({ id: polls.id });
    if (d.labels.length)
      await db.insert(pollOptions).values(
        d.labels.map((l, sort) => {
          const [emoji, ...rest] = l.split(" ");
          return { pollId: p.id, emoji, label: rest.join(" "), sort };
        }),
      );
  }
  await seedQuiz(db, event.id, [
    { prompt: "生成式 AI 中的「LLM」代表什麼？", lines: ["Low Latency Machine", "* Large Language Model", "Linear Logic Module", "Local Learning Mesh"] },
    { prompt: "下列哪些屬於零信任資安的原則？（複選）", kind: "multi", lines: ["* 永不信任，持續驗證", "* 最小權限存取", "內網裝置一律信任", "* 假設已遭入侵"] },
    { prompt: "雲端「隨用隨付」代表閒置資源也不會產生任何費用。", kind: "truefalse", lines: ["⭕ 對", "* ❌ 錯"] },
  ]);
  console.log(`✓ 建立研討會示範活動「${event.name}」：${list.length} 位參與者，11 位已現場報到，報名 ${people.length} 人`);
  console.log("  現場報到入口：/e/forum/onsite（報到碼請到後台 → 現場自助報到查看）");
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
