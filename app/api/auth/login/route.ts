import { NextResponse } from "next/server";
import {
  createSession,
  SESSION_COOKIE,
  sessionCookieOptions,
  verifyPassword,
  type Role,
} from "@/lib/auth";
import { getDb, isDbNotConfiguredError } from "@/lib/db";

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
    const rows = await db<
      { id: number; username: string; role: Role; password_hash: string }[]
    >`
      SELECT id, username, role, password_hash
      FROM users
      WHERE username = ${username.toLowerCase()}
      LIMIT 1
    `;
    const found = rows[0];
    if (!found || !(await verifyPassword(password, found.password_hash))) {
      return NextResponse.json(
        { error: "用户名或密码错误" },
        { status: 401 },
      );
    }

    const user = {
      id: found.id,
      username: found.username,
      role: found.role,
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
