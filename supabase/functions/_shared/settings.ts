import type { Role } from "./auth.ts";
import { getDb } from "./db.ts";

export type SettingsProfile = {
  id: number;
  username: string;
  display_name: string;
  real_name: string | null;
  role: Role;
  is_approved: boolean;
  is_active: boolean;
  email: string | null;
  avatar_url: string | null;
  target_score: number | null;
  class_name: string | null;
  auth_user_id: string | null;
  theme: string;
};

export const PROFILE_THEMES = ["blue-pink", "red-white", "blue-white"] as const;
export type ProfileTheme = (typeof PROFILE_THEMES)[number];

export function isValidTheme(value: unknown): value is ProfileTheme {
  return (
    typeof value === "string" &&
    (PROFILE_THEMES as readonly string[]).includes(value)
  );
}

export async function getSettingsProfile(
  userId: number,
): Promise<SettingsProfile | null> {
  const db = await getDb();
  const rows = await db<SettingsProfile[]>`
    SELECT p.id, u.username, p.display_name, p.real_name, p.role,
           p.is_approved, p.is_active, p.email, p.avatar_url,
           p.target_score::float8 AS target_score,
           c.name AS class_name, p.auth_user_id,
           COALESCE(p.theme, 'blue-pink') AS theme
    FROM profiles p
    JOIN users u ON u.id = p.id
    LEFT JOIN classes c ON c.id = p.class_id
    WHERE p.id = ${userId}
    LIMIT 1
  `;
  return rows[0] ?? null;
}

export async function updateProfileBasicInfo(input: {
  userId: number;
  displayName: string;
  realName: string | null;
}): Promise<SettingsProfile | null> {
  const db = await getDb();
  const rows = await db<{ id: number }[]>`
    UPDATE profiles
    SET display_name = ${input.displayName},
        real_name = ${input.realName},
        updated_at = now()
    WHERE id = ${input.userId}
    RETURNING id
  `;
  if (!rows[0]) return null;
  return getSettingsProfile(input.userId);
}

export async function updateProfileAvatarUrl(input: {
  userId: number;
  avatarUrl: string;
}): Promise<void> {
  const db = await getDb();
  await db`
    UPDATE profiles
    SET avatar_url = ${input.avatarUrl}, updated_at = now()
    WHERE id = ${input.userId}
  `;
}

export async function updateProfileTargetScore(input: {
  userId: number;
  targetScore: number;
}): Promise<void> {
  const db = await getDb();
  await db`
    UPDATE profiles
    SET target_score = ${input.targetScore}, updated_at = now()
    WHERE id = ${input.userId}
  `;
}

export async function updateProfileTheme(input: {
  userId: number;
  theme: ProfileTheme;
}): Promise<void> {
  const db = await getDb();
  await db`
    UPDATE profiles
    SET theme = ${input.theme}, updated_at = now()
    WHERE id = ${input.userId}
  `;
}

export async function getProfileEmailBinding(userId: number): Promise<{
  email: string | null;
  auth_user_id: string | null;
  avatar_url: string | null;
} | null> {
  const db = await getDb();
  const rows = await db<
    { email: string | null; auth_user_id: string | null; avatar_url: string | null }[]
  >`
    SELECT email, auth_user_id, avatar_url FROM profiles WHERE id = ${userId} LIMIT 1
  `;
  return rows[0] ?? null;
}

export async function updateProfileEmailByAuthUserId(input: {
  authUserId: string;
  email: string;
}): Promise<number> {
  const db = await getDb();
  const rows = await db<{ id: number }[]>`
    UPDATE profiles
    SET email = ${input.email}, updated_at = now()
    WHERE auth_user_id = ${input.authUserId}
    RETURNING id
  `;
  return rows.length;
}

export async function getStudentDefaultTargetScore(
  userId: number,
): Promise<number> {
  const db = await getDb();
  const rows = await db<{ target_score: number | null }[]>`
    SELECT target_score::float8 AS target_score
    FROM profiles
    WHERE id = ${userId}
    LIMIT 1
  `;
  const value = rows[0]?.target_score;
  return typeof value === "number" && Number.isFinite(value) ? value : 6.5;
}
