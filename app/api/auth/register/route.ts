import { NextResponse } from "next/server";
import {
  createSession,
  hashPassword,
  SESSION_COOKIE,
  sessionCookieOptions,
  type Role,
} from "@/lib/auth";
import { getDb, isDbNotConfiguredError } from "@/lib/db";

const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/;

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
  const role = body.role;

  if (!USERNAME_RE.test(username)) {
    return NextResponse.json(
      { error: "用户名需为 3–20 位字母、数字或下划线" },
      { status: 400 },
    );
  }
  if (
    typeof password !== "string" ||
    password.length < 6 ||
    password.length > 72
  ) {
    return NextResponse.json(
      { error: "密码长度需为 6–72 位" },
      { status: 400 },
    );
  }
  if (role !== "student" && role !== "teacher") {
    return NextResponse.json(
      { error: "身份只能是学生或老师" },
      { status: 400 },
    );
  }

  try {
    const db = await getDb();
    const passwordHash = await hashPassword(password);
    const rows = await db<{ id: number; username: string; role: Role }[]>`
      INSERT INTO users (username, password_hash, role)
      VALUES (${username.toLowerCase()}, ${passwordHash}, ${role})
      ON CONFLICT (username) DO NOTHING
      RETURNING id, username, role
    `;
    if (rows.length === 0) {
      return NextResponse.json(
        { error: "该用户名已被注册" },
        { status: 409 },
      );
    }

    const user = rows[0];
    const { token } = await createSession(user.id);
    const res = NextResponse.json({ user }, { status: 201 });
    res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions);
    return res;
  } catch (err) {
    if (isDbNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[register]", err);
    return NextResponse.json(
      { error: "服务器出错了，请稍后再试" },
      { status: 500 },
    );
  }
}
