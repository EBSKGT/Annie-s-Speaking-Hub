import { NextResponse } from "next/server";
import {
  createSession,
  SESSION_COOKIE,
  sessionCookieOptions,
  verifyPassword,
  type Role,
} from "@/lib/auth";
import { getDb, isDbNotConfiguredError } from "@/lib/db";

type LoginRow = {
  id: number;
  username: string;
  password_hash: string;
  display_name: string;
  role: Role;
  is_approved: boolean;
  is_active: boolean;
};

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "请求格式不正确" }, { status: 400 });
  }

  const username =
    typeof body.username === "string" ? body.username.trim() : "";
  const password = body.password;

  if (!username || typeof password !== "string" || !password) {
    return NextResponse.json(
      { error: "请输入用户名和密码" },
      { status: 400 },
    );
  }

  try {
    const db = await getDb();
    const rows = await db<LoginRow[]>`
      SELECT u.id, u.username, u.password_hash,
             p.display_name, p.role, p.is_approved, p.is_active
      FROM users u
      JOIN profiles p ON p.id = u.id
      WHERE u.username = ${username.toLowerCase()}
      LIMIT 1
    `;
    const found = rows[0];
    if (!found || !(await verifyPassword(password, found.password_hash))) {
      return NextResponse.json(
        { error: "用户名或密码错误" },
        { status: 401 },
      );
    }

    if (!found.is_active) {
      return NextResponse.json(
        { error: "账号已被停用，请联系管理员" },
        { status: 403 },
      );
    }

    if (!found.is_approved) {
      return NextResponse.json(
        {
          error:
            found.role === "teacher"
              ? "教师账号待管理员审批，请等待管理员通过后再登录"
              : "账号待管理员审批",
        },
        { status: 403 },
      );
    }

    const user = {
      id: found.id,
      username: found.username,
      display_name: found.display_name,
      role: found.role,
      is_approved: found.is_approved,
    };
    const { token } = await createSession(user.id);
    const res = NextResponse.json({ user });
    res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions);
    return res;
  } catch (err) {
    if (isDbNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[login]", err);
    return NextResponse.json(
      { error: "服务器出错了，请稍后再试" },
      { status: 500 },
    );
  }
}
