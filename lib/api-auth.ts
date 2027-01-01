import "server-only";
import { NextResponse } from "next/server";
import { getCurrentUser, type AuthUser, type Role } from "./auth";

/** API 路由守卫：必须登录、已审批，且角色在允许列表内 */
export async function requireApiRoles(
  roles: Role[],
): Promise<{ user: AuthUser } | { response: NextResponse }> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      response: NextResponse.json({ error: "未登录" }, { status: 401 }),
    };
  }
  if (!user.is_approved) {
    return {
      response: NextResponse.json({ error: "账号未通过审批" }, { status: 403 }),
    };
  }
  if (!roles.includes(user.role)) {
    return {
      response: NextResponse.json({ error: "无权限" }, { status: 403 }),
    };
  }
  return { user };
}
