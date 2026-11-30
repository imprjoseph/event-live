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
import { adminUsers, eventMembers, eventState, events, participants } from "../src/db/schema";
import bcrypt from "bcryptjs";
import { AVATARS } from "../src/lib/avatars";
import { DEFAULT_CHECKIN_FIELDS } from "../src/lib/checkin-validate";
import { randomToken } from "../src/lib/crypto";
import { identityHash } from "../src/lib/identity";

const reset = process.argv.includes("--reset");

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
    return;
  }
  if (existing) await db.delete(events).where(eq(events.id, existing.id));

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
        stampGoal: 3,
        screenToken: randomToken(18),
        createdBy: admin.id,
      })
      .returning()
  )[0];
  await db.insert(eventMembers).values({ eventId: event.id, userId: admin.id, role: "owner" });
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
        checkedInAt: new Date(now - (NAMES.length - i) * 47_000),
        lastSeenAt: new Date(now - (NAMES.length - i) * 47_000),
      };
    }),
  );

  console.log(`✓ 建立示範活動「${event.name}」與 ${NAMES.length} 位示範參與者`);
  console.log("  手機入口：/e/demo");
  console.log("  大螢幕：請登入後台 → 活動 → 開啟大螢幕");
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
