import "server-only";
import {
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "./db";

const scrypt = promisify(scryptCallback) as (
  password: string,
  salt: string,
  keylen: number,
) => Promise<Buffer>;

export const SESSION_COOKIE = "session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 天（秒）

export type Role = "student" | "teacher" | "admin";

export type AuthUser = {
  id: number;
  username: string;
  display_name: string;
  role: Role;
  is_approved: boolean;
  is_active: boolean;
  class_id: string | null;
};

export const sessionCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: SESSION_MAX_AGE,
};

export function homePathForRole(role: Role): string {
  if (role === "admin") return "/admin";
  if (role === "teacher") return "/teacher";
  return "/student";
}

/** 把明文密码加随机盐后用 scrypt 哈希，存成 "salt:hash" */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = await scrypt(password, salt, 64);
  return `${salt}:${derived.toString("hex")}`;
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  const actual = await scrypt(password, salt, 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** 创建会话：返回给浏览器的随机 token 只存 Cookie，数据库只存它的 SHA-256 */
export async function createSession(
  userId: number,
): Promise<{ token: string; expiresAt: Date }> {
  const db = await getDb();
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE * 1000);
  await db`
    INSERT INTO sessions (token_hash, user_id, expires_at)
    VALUES (${hashToken(token)}, ${userId}, ${expiresAt})
  `;
  return { token, expiresAt };
}

export async function destroySession(token: string): Promise<void> {
  const db = await getDb();
  await db`DELETE FROM sessions WHERE token_hash = ${hashToken(token)}`;
}

export async function getUserByToken(token: string): Promise<AuthUser | null> {
  const db = await getDb();
  const rows = await db<AuthUser[]>`
    SELECT u.id, u.username, p.display_name, p.role, p.is_approved, p.is_active, p.class_id
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    JOIN profiles p ON p.id = u.id
    WHERE s.token_hash = ${hashToken(token)}
      AND s.expires_at > now()
      AND p.is_active = true
    LIMIT 1
  `;
  return rows[0] ?? null;
}

export async function getSessionToken(): Promise<string | null> {
  const cookieStore = await cookies();
  return cookieStore.get(SESSION_COOKIE)?.value ?? null;
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  const token = await getSessionToken();
  if (!token) return null;
  return getUserByToken(token);
}

/** 页面守卫：未登录跳回首页；账号异常/身份不符跳到自己的首页 */
export async function requireRole(allowed: Role | Role[]): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/");
  if (!user.is_approved) redirect("/");

  const roles = Array.isArray(allowed) ? allowed : [allowed];
  if (!roles.includes(user.role)) {
    redirect(homePathForRole(user.role));
  }

  return user;
}
