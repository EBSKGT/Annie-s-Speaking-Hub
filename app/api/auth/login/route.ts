import { NextResponse } from "next/server";
import {
  createSession,
  SESSION_COOKIE,
  sessionCookieOptions,
  type Role,
} from "@/lib/auth";
import { getDb, isDbNotConfiguredError } from "@/lib/db";
import {
  issuePendingProfileToken,
  REG_COOKIE,
  regCookieOptions,
} from "@/lib/registration";
import { normalizeEmail, validateEmail } from "@/lib/profile-rules";
import {
  getServerAuthClient,
  isAuthConfigError,
  mapAuthError,
} from "@/lib/supabase/auth-server";

type LoginProfileRow = {
  id: number;
  username: string;
  display_name: string;
  real_name: string | null;
  role: Role;
  is_approved: boolean;
  is_active: boolean;
  email: string | null;
  auth_user_id: string | null;
  extra: unknown;
};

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
  if (typeof password !== "string" || !password) {
    return NextResponse.json({ error: "请填写邮箱和密码" }, { status: 400 });
  }

  try {
    const db = await getDb();
    const rows = await db<LoginProfileRow[]>`
      SELECT p.id, u.username, p.display_name, p.real_name, p.role,
             p.is_approved, p.is_active, p.email, p.auth_user_id, p.extra
      FROM profiles p
      JOIN users u ON u.id = p.id
      WHERE lower(p.email) = ${email}
      LIMIT 1
    `;
    const profile = rows[0];
    if (!profile) {
      return NextResponse.json(
        { error: "账号不存在，请先注册", code: "account_not_found" },
        { status: 404 },
      );
    }
    if (!profile.auth_user_id || !profile.email) {
      return NextResponse.json(
        {
          error: "该账号尚未完成邮箱认证绑定，请联系管理员处理",
          code: "auth_not_bound",
        },
        { status: 409 },
      );
    }

    const auth = getServerAuthClient();
    const { data, error } = await auth.auth.signInWithPassword({
      email: profile.email,
      password,
    });
    if (error) {
      const info = mapAuthError(error, "signIn");
      const message =
        info.code === "invalid_credentials"
          ? "密码错误，请重新输入"
          : info.message;
      return NextResponse.json(
        { error: message, code: info.code },
        { status: info.status },
      );
    }
    const authUser = data.user;
    if (!authUser || authUser.id !== profile.auth_user_id) {
      return NextResponse.json(
        { error: "认证账号与本地账号不匹配，请联系管理员", code: "auth_mismatch" },
        { status: 409 },
      );
    }

    const extra =
      profile.extra && typeof profile.extra === "object"
        ? (profile.extra as Record<string, unknown>)
        : {};
    if (extra.registration_status === "pending_profile" || !profile.display_name) {
      const regToken = await issuePendingProfileToken(profile.id);
      const res = NextResponse.json({
        ok: true,
        registrationIncomplete: true,
        next: "/register/complete",
        email: profile.email,
      });
      res.cookies.set(REG_COOKIE, regToken, regCookieOptions);
      return res;
    }

    if (!profile.is_active) {
      return NextResponse.json(
        { error: "账号已被停用，请联系管理员", code: "account_disabled" },
        { status: 403 },
      );
    }
    if (!profile.is_approved) {
      return NextResponse.json(
        {
          error:
            profile.role === "teacher"
              ? "教师账号待管理员审批，请等待管理员通过后再登录"
              : "账号待管理员审批",
          code: "pending_approval",
        },
        { status: 403 },
      );
    }

    const user = {
      id: profile.id,
      username: profile.username,
      display_name: profile.display_name,
      real_name: profile.real_name,
      role: profile.role,
      is_approved: profile.is_approved,
      is_active: profile.is_active,
      email: profile.email,
    };
    const { token } = await createSession(user.id);
    const res = NextResponse.json({ user });
    res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions);
    return res;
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
    console.error("[login]", err);
    return NextResponse.json(
      { error: "登录失败，请稍后再试" },
      { status: 500 },
    );
  }
}
