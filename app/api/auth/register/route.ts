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

type TxResult =
  | { error: string; status: number }
  | {
      user: {
        id: number;
        username: string;
        display_name: string;
        role: Role;
        is_approved: boolean;
      };
      pendingApproval: boolean;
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
  const rawDisplayName =
    typeof body.display_name === "string" ? body.display_name.trim() : "";
  const roleInput = body.role;
  const inviteCode =
    typeof body.inviteCode === "string" ? body.inviteCode.trim() : "";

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
  if (rawDisplayName.length > 50) {
    return NextResponse.json({ error: "姓名不能超过 50 个字" }, { status: 400 });
  }

  const role: Role | null =
    roleInput === undefined || roleInput === null || roleInput === ""
      ? "student"
      : roleInput === "student" || roleInput === "teacher"
        ? roleInput
        : null;
  if (!role) {
    return NextResponse.json(
      { error: "身份只能是学生或老师" },
      { status: 400 },
    );
  }
  if (role === "teacher" && !inviteCode) {
    return NextResponse.json(
      { error: "教师注册需要填写邀请码" },
      { status: 400 },
    );
  }

  const usernameLower = username.toLowerCase();
  const displayName = rawDisplayName || username;

  try {
    const db = await getDb();
    const passwordHash = await hashPassword(password);

    const result = await db.begin<TxResult>(async (tx) => {
      let inviteCodeId: string | null = null;
      if (role === "teacher") {
        const codes = await tx<{ id: string }[]>`
          SELECT id
          FROM teacher_invite_codes
          WHERE code = ${inviteCode}
            AND is_active = true
            AND (expires_at IS NULL OR expires_at > now())
            AND used_count < max_uses
          FOR UPDATE
        `;
        if (codes.length === 0) {
          return { error: "邀请码无效、已过期或已用完", status: 400 };
        }
        inviteCodeId = codes[0].id;
      }

      const rows = await tx<{ id: number; username: string }[]>`
        INSERT INTO users (username, password_hash)
        VALUES (${usernameLower}, ${passwordHash})
        ON CONFLICT (username) DO NOTHING
        RETURNING id, username
      `;
      if (rows.length === 0) {
        return { error: "该用户名已被注册", status: 409 };
      }

      const userRow = rows[0];
      const isApproved = role === "student";
      await tx`
        INSERT INTO profiles (id, display_name, role, is_approved)
        VALUES (${userRow.id}, ${displayName}, ${role}, ${isApproved})
      `;

      if (role === "teacher" && inviteCodeId) {
        await tx`
          UPDATE teacher_invite_codes
          SET used_count = used_count + 1
          WHERE id = ${inviteCodeId}
        `;
        await tx`
          INSERT INTO teacher_invite_code_uses (code_id, code, user_id)
          VALUES (${inviteCodeId}, ${inviteCode}, ${userRow.id})
        `;
      }

      return {
        user: {
          id: userRow.id,
          username: userRow.username,
          display_name: displayName,
          role,
          is_approved: isApproved,
        },
        pendingApproval: role === "teacher",
      };
    });

    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    if (result.pendingApproval) {
      return NextResponse.json(
        { user: result.user, pendingApproval: true },
        { status: 201 },
      );
    }

    const { token } = await createSession(result.user.id);
    const res = NextResponse.json(
      { user: result.user, pendingApproval: false },
      { status: 201 },
    );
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
