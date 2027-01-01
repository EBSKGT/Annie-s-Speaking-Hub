import "server-only";
import { NextResponse } from "next/server";
import { getCurrentUser, type AuthUser } from "./auth";
import { getDb } from "./db";
import type { AdminUserRow, TeacherInviteCodeRow } from "./admin-types";

function toIsoString(value: unknown): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

/** API 路由守卫：仅已审批通过的管理员可调用 */
export async function getAdminForApi(): Promise<
  { user: AuthUser } | { response: NextResponse }
> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      response: NextResponse.json({ error: "未登录" }, { status: 401 }),
    };
  }
  if (user.role !== "admin" || !user.is_approved) {
    return {
      response: NextResponse.json({ error: "无权限" }, { status: 403 }),
    };
  }
  return { user };
}

type AdminUserDbRow = {
  id: number;
  username: string;
  display_name: string;
  student_no: string | null;
  role: AdminUserRow["role"];
  is_approved: boolean;
  is_active: boolean;
  class_id: string | null;
  created_at: Date | string;
};

type InviteCodeDbRow = {
  id: string;
  code: string;
  max_uses: number;
  used_count: number;
  expires_at: Date | string | null;
  is_active: boolean;
  created_at: Date | string;
};

export async function listAdminUsers(): Promise<AdminUserRow[]> {
  const db = await getDb();
  const rows = await db<AdminUserDbRow[]>`
    SELECT u.id, u.username, p.display_name, p.student_no, p.role,
           p.is_approved, p.is_active, p.class_id, p.created_at
    FROM users u
    JOIN profiles p ON p.id = u.id
    ORDER BY (NOT p.is_approved) DESC, u.id DESC
  `;
  return rows.map((row) => ({ ...row, created_at: toIsoString(row.created_at) }));
}

type InviteCodeUseDbRow = {
  code_id: string;
  user_id: number;
  username: string;
  display_name: string;
  used_at: Date | string;
};

export async function listTeacherInviteCodes(): Promise<TeacherInviteCodeRow[]> {
  const db = await getDb();
  const rows = await db<InviteCodeDbRow[]>`
    SELECT id, code, max_uses, used_count, expires_at, is_active, created_at
    FROM teacher_invite_codes
    ORDER BY created_at DESC
    LIMIT 30
  `;
  const useRows = await db<InviteCodeUseDbRow[]>`
    SELECT u.code_id, u.user_id, us.username, p.display_name, u.used_at
    FROM teacher_invite_code_uses u
    JOIN users us ON us.id = u.user_id
    JOIN profiles p ON p.id = u.user_id
    ORDER BY u.used_at DESC
  `;
  const usesByCode = new Map<string, TeacherInviteCodeRow["used_by"]>();
  for (const use of useRows) {
    const list = usesByCode.get(use.code_id) ?? [];
    list.push({
      user_id: use.user_id,
      username: use.username,
      display_name: use.display_name,
      used_at: toIsoString(use.used_at),
    });
    usesByCode.set(use.code_id, list);
  }
  return rows.map((row) => ({
    ...row,
    expires_at: row.expires_at ? toIsoString(row.expires_at) : null,
    created_at: toIsoString(row.created_at),
    used_by: usesByCode.get(row.id) ?? [],
  }));
}
