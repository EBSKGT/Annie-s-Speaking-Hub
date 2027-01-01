import { NextResponse } from "next/server";
import { getDb, isDbNotConfiguredError } from "@/lib/db";
import {
  normalizeEmail,
  validateEmail,
  validatePassword,
} from "@/lib/profile-rules";
import {
  validateInviteCodeRow,
  type InviteCodeRow,
} from "@/lib/registration";
import {
  getServerAuthClient,
  isAuthConfigError,
  mapAuthError,
} from "@/lib/supabase/auth-server";

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "请求格式不正确" }, { status: 400 });
  }

  const email = normalizeEmail(body.email);
  const emailError = validateEmail(email);
  if (emailError) {
    return NextResponse.json({ error: emailError }, { status: 400 });
  }
  const password = body.password;
  const passwordError = validatePassword(password);
  if (passwordError) {
    return NextResponse.json({ error: passwordError }, { status: 400 });
  }
  const roleInput = body.role;
  const role =
    roleInput === undefined ||
    roleInput === null ||
    roleInput === "" ||
    roleInput === "student"
      ? "student"
      : roleInput === "teacher"
        ? "teacher"
        : null;
  if (!role) {
    return NextResponse.json(
      { error: "身份只能是学生或老师" },
      { status: 400 },
    );
  }
  const inviteCode =
    typeof body.inviteCode === "string" ? body.inviteCode.trim() : "";
  if (role === "teacher" && !inviteCode) {
    return NextResponse.json(
      { error: "教师注册需要填写邀请码" },
      { status: 400 },
    );
  }

  try {
    const db = await getDb();

    const existingProfile = await db<{ id: number }[]>`
      SELECT id FROM profiles
      WHERE lower(email) = ${email}
      LIMIT 1
    `;
    if (existingProfile[0]) {
      return NextResponse.json(
        { error: "该邮箱已注册，请直接登录", code: "email_registered" },
        { status: 409 },
      );
    }

    if (role === "teacher") {
      const rows = await db<InviteCodeRow[]>`
        SELECT id, code, max_uses, used_count, expires_at, is_active
        FROM teacher_invite_codes
        WHERE UPPER(code) = UPPER(${inviteCode})
        LIMIT 1
      `;
      const inviteError = validateInviteCodeRow(rows[0]);
      if (inviteError) {
        return NextResponse.json(
          { error: inviteError, code: "invite_invalid" },
          { status: 400 },
        );
      }
    }

    const auth = getServerAuthClient();
    const { data, error } = await auth.auth.signUp({
      email,
      password: password as string,
      options: {
        data: {
          pending_role: role,
          pending_invite_code:
            role === "teacher" ? inviteCode.toUpperCase() : null,
        },
      },
    });

    if (error) {
      const info = mapAuthError(error, "signUp");
      return NextResponse.json(
        { error: info.message, code: info.code },
        { status: info.status },
      );
    }
    if (!data.user) {
      return NextResponse.json(
        { error: "发送验证码失败，请稍后重试" },
        { status: 502 },
      );
    }
    // 若 Supabase 未开启邮箱验证（Confirm email），signUp 会直接返回已确认会话，验证码流程无法进行
    if (data.session && data.user.email_confirmed_at) {
      return NextResponse.json(
        {
          error:
            "Supabase Auth 尚未开启邮箱验证（Confirm email），无法发送验证码，请联系管理员检查配置",
          code: "email_confirm_disabled",
        },
        { status: 503 },
      );
    }

    return NextResponse.json({
      ok: true,
      requiresVerification: true,
      email,
      role,
    });
  } catch (err) {
    if (isAuthConfigError(err)) {
      return NextResponse.json(
        { error: err.message, code: "auth_not_configured" },
        { status: 503 },
      );
    }
    if (isDbNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[register start]", err);
    return NextResponse.json(
      { error: "发送验证码失败，请稍后重试" },
      { status: 500 },
    );
  }
}
