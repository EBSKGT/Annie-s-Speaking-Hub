import { getDb } from "./db.ts";
import { HttpError } from "./http.ts";
import { getServerAuthClient } from "./supabase/auth-server.ts";

export type Role = "student" | "teacher" | "admin";

export type AuthUser = {
  id: number;
  username: string;
  display_name: string;
  real_name: string | null;
  role: Role;
  is_approved: boolean;
  is_active: boolean;
  class_id: string | null;
  email: string | null;
  avatar_url: string | null;
  auth_user_id: string | null;
  target_score: number | null;
  theme: string;
  extra: unknown;
};

// 同一 Edge Function 实例内缓存 token -> auth user id，减少对 Supabase Auth 的重复网络校验；
// 角色、启用状态、审批状态等仍每次从数据库实时读取。
const AUTH_TOKEN_CACHE_TTL_MS = 30_000;
const authTokenCache = new Map<string, { userId: string; expiresAt: number }>();

async function resolveAuthUserId(token: string): Promise<string | null> {
  const now = Date.now();
  const cached = authTokenCache.get(token);
  if (cached && cached.expiresAt > now) {
    return cached.userId;
  }
  if (cached) authTokenCache.delete(token);

  const auth = getServerAuthClient();
  const { data, error } = await auth.auth.getUser(token);
  if (error || !data.user?.id) {
    authTokenCache.delete(token);
    return null;
  }
  if (authTokenCache.size > 200) authTokenCache.clear();
  authTokenCache.set(token, {
    userId: data.user.id,
    expiresAt: now + AUTH_TOKEN_CACHE_TTL_MS,
  });
  return data.user.id;
}

/** 从 Authorization Bearer（Supabase Auth access token）解析当前登录用户 */
export async function getAuthUser(req: Request): Promise<AuthUser | null> {
  const header = req.headers.get("Authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim();
  if (!token) return null;

  const authUserId = await resolveAuthUserId(token);
  if (!authUserId) return null;

  const db = await getDb();
  const rows = await db<AuthUser[]>`
    SELECT p.id, u.username, p.display_name, p.real_name, p.role,
           p.is_approved, p.is_active, p.class_id, p.email, p.avatar_url,
           p.auth_user_id, p.target_score::float8 AS target_score,
           COALESCE(p.theme, 'blue-pink') AS theme, p.extra
    FROM profiles p
    JOIN users u ON u.id = p.id
    WHERE p.auth_user_id = ${authUserId}
    LIMIT 1
  `;
  return rows[0] ?? null;
}

/** 接口守卫：必须已登录、账号启用且已审批，并且角色在允许列表内 */
export async function authorize(req: Request, roles: Role[]): Promise<AuthUser> {
  const user = await getAuthUser(req);
  if (!user) {
    throw new HttpError("未登录", 401);
  }
  if (!user.is_active) {
    throw new HttpError("账号已被停用，请联系管理员", 403);
  }
  if (!user.is_approved) {
    throw new HttpError("账号未通过审批", 403);
  }
  if (!roles.includes(user.role)) {
    throw new HttpError("无权限", 403);
  }
  return user;
}

/** 仅已审批通过的管理员可调用 */
export async function authorizeAdmin(req: Request): Promise<AuthUser> {
  return authorize(req, ["admin"]);
}
