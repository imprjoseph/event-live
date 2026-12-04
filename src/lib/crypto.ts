import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

let cachedSecret: string | undefined;

/**
 * 應用程式密鑰：用於 HMAC 參與者 token 與身分雜湊。
 * 正式環境必須設定 APP_SECRET；開發環境若未設定，會在 .data/app-secret 自動產生一組（不進版控）。
 */
export function appSecret(): string {
  if (cachedSecret) return cachedSecret;
  const env = process.env.APP_SECRET;
  if (env && env.length >= 32) return (cachedSecret = env);
  if (process.env.NODE_ENV === "production" && process.env.DATABASE_URL) {
    throw new Error("APP_SECRET 未設定或長度不足 32 字元");
  }
  const file = path.join(process.cwd(), ".data", "app-secret");
  try {
    cachedSecret = fs.readFileSync(file, "utf8").trim();
  } catch {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    cachedSecret = randomBytes(32).toString("base64url");
    fs.writeFileSync(file, cachedSecret, { mode: 0o600 });
  }
  return cachedSecret;
}

export function randomToken(bytes = 24): string {
  return randomBytes(bytes).toString("base64url");
}

export function randomDigits(len: number): string {
  const buf = randomBytes(len);
  return Array.from(buf, (b) => String(b % 10)).join("");
}

/** 不含易混淆字元的短代碼 */
export function randomCode(len: number): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const buf = randomBytes(len);
  return Array.from(buf, (b) => alphabet[b % alphabet.length]).join("");
}

export function sha256(input: string): string {
  return createHash("sha256").update(input).digest("base64url");
}

export function hmac(input: string, secret = appSecret()): string {
  return createHmac("sha256", secret).update(input).digest("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** 簽發 `${id}.${sig}` 形式的 token；scope 區分用途避免互用 */
export function signId(scope: string, id: string, version: number): string {
  return `${id}.${hmac(`${scope}:${id}:${version}`).slice(0, 32)}`;
}

export function parseSignedId(token: string | undefined | null): { id: string; sig: string } | null {
  if (!token) return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const id = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!/^[0-9a-f-]{36}$/i.test(id) || sig.length !== 32) return null;
  return { id, sig };
}

export function verifySignedId(scope: string, token: string | undefined | null, version: number): string | null {
  const parsed = parseSignedId(token);
  if (!parsed) return null;
  const expected = signId(scope, parsed.id, version).slice(parsed.id.length + 1);
  return safeEqual(expected, parsed.sig) ? parsed.id : null;
}
