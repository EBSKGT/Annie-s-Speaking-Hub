import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { getDb } from "./db";
import type { Role } from "./auth";

export const REG_COOKIE = "reg_complete";
export const REG_COOKIE_MAX_AGE = 60 * 30; // 30 分钟

export const regCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: REG_COOKIE_MAX_AGE,
};

export class RegistrationError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.name = "RegistrationError";
    this.status = status;
    this.code = code;
  }
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export type PendingProfile = {
  id: number;
  username: string;
  display_name: string;
  real_name: string | null;
  role: Role;
  email: string | null;
  is_approved: boolean;
  extra: Record<string, unknown>;
};

export type InviteCodeRow = {
  id: string;
  code: string;
  max_uses: number;
  used_count: number;
  expires_at: Date | string | null;
  is_active: boolean;
};

export function validateInviteCodeRow(
  row: InviteCodeRow | undefined,
): string | null {
  if (!row) return "教师邀请码无效";
  if (!row.is_active) return "教师邀请码已停用";
  if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) {
    return "教师邀请码已过期";
  }
  if (row.used_count >= row.max_uses) {
    return "教师邀请码已用完";
  }
  return null;
}

function asExtra(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return { ...(value as Record<string, unknown>) };
  }
  return {};
}

export async function issuePendingProfileToken(userId: number): Promise<string> {
  const db = await getDb();
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(
    Date.now() + REG_COOKIE_MAX_AGE * 1000,
  ).toISOString();
  const patch = {
    registration_status: "pending_profile",
    registration_token_hash: hashToken(token),
    registration_token_expires_at: expiresAt,
  };
  await db`
    UPDATE profiles
    SET extra = COALESCE(extra, '{}'::jsonb) || ${db.json(patch)},
        updated_at = now()
    WHERE id = ${userId}
  `;
  return token;
}

export async function updatePendingInviteCode(
  userId: number,
  inviteCode: string | null,
): Promise<void> {
  if (!inviteCode) return;
  const db = await getDb();
  const patch = { pending_invite_code: inviteCode.toUpperCase() };
  await db`
    UPDATE profiles
    SET extra = COALESCE(extra, '{}'::jsonb) || ${db.json(patch)},
        updated_at = now()
    WHERE id = ${userId}
  `;
}

export async function getPendingProfileByToken(
  token: string,
): Promise<PendingProfile | null> {
  if (!token) return null;
  const db = await getDb();
  const rows = await db<PendingProfile[]>`
    SELECT p.id, u.username, p.display_name, p.real_name, p.role, p.email,
           p.is_approved, p.extra
    FROM profiles p
    JOIN users u ON u.id = p.id
    WHERE p.extra->>'registration_status' = 'pending_profile'
      AND p.extra->>'registration_token_hash' = ${hashToken(token)}
      AND (p.extra->>'registration_token_expires_at')::timestamptz > now()
    LIMIT 1
  `;
  return rows[0] ?? null;
}

export function stripPendingRegistrationFields(
  extra: unknown,
): Record<string, unknown> {
  const clean = asExtra(extra);
  delete clean.registration_status;
  delete clean.registration_token_hash;
  delete clean.registration_token_expires_at;
  delete clean.pending_invite_code;
  return clean;
}
