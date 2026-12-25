import "server-only";
import { and, eq, isNull, ne } from "drizzle-orm";
import { getDb } from "@/db";
import { adminInvites, adminUsers } from "@/db/schema";
import { audit } from "@/lib/audit";
import { sendMail, type MailInput } from "@/lib/mailer";
import { buildResetEmail } from "@/lib/reset-email";
import { newLink } from "./members";

/** 寄到信箱的重設連結效期較短（管理員手動產生的是 72 小時） */
export const RESET_MAIL_TTL_MIN = 60;

type Sender = (m: MailInput) => Promise<{ via: string }>;

/**
 * 忘記密碼：帳號存在且未停用時，寄出一次性重設連結。
 * 結果只供紀錄與測試使用，不可回給前端，否則能用來試探哪些 Email 有帳號。
 * 寄出成功才作廢先前的連結；寄送失敗則刪除這次的連結，先前的仍可使用。
 */
export async function requestPasswordReset(emailRaw: string, base: string, ip: string, send: Sender = sendMail): Promise<"sent" | "skipped" | "failed"> {
  const db = await getDb();
  const user = (await db.select().from(adminUsers).where(eq(adminUsers.email, emailRaw.trim().toLowerCase())).limit(1))[0];
  if (!user || user.disabledAt) return "skipped";

  const link = await newLink({ kind: "reset", email: user.email, userId: user.id }, RESET_MAIL_TTL_MIN * 60_000);
  const mail = buildResetEmail({ name: user.name, url: `${base}/admin/invite/${link.token}`, minutes: RESET_MAIL_TTL_MIN });
  try {
    await send({ to: user.email, ...mail, fromName: "HiLive" });
  } catch (e) {
    console.error("[password-reset] send failed:", (e as Error).message);
    await db.delete(adminInvites).where(eq(adminInvites.id, link.id));
    await audit(null, { type: "system" }, "account.reset_mail_failed", { userId: user.id, name: user.name }, ip);
    return "failed";
  }
  await db
    .delete(adminInvites)
    .where(and(eq(adminInvites.userId, user.id), eq(adminInvites.kind, "reset"), isNull(adminInvites.usedAt), ne(adminInvites.id, link.id)));
  await audit(null, { type: "system" }, "account.reset_mail", { userId: user.id, name: user.name }, ip);
  return "sent";
}
