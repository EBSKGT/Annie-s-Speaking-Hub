import { NextResponse } from "next/server";
import type { Role } from "@/lib/auth";
import { getDb, isDbNotConfiguredError } from "@/lib/db";
import { normalizeEmail, validateEmail } from "@/lib/profile-rules";
import {
  issuePendingProfileToken,
  REG_COOKIE,
  regCookieOptions,
  updatePendingInviteCode,
} from "@/lib/registration";
import {
  getServerAuthClient,
  isAuthConfigError,
  mapAuthError,
} from "@/lib/supabase/auth-server";

type ExistingProfileRow = {
  id: number;
  role: Role;
  display_name: string;
  email: string | null;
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
  const token = typeof body.token === "string" ? body.token.trim() : "";
  if (!/^\d{6}$/.test(token)) {
    return NextResponse.json(
      { error: "请输入 6 位数字邮箱验证码" },
      { status: 400 },
    );
  }

  try {
    const auth = getServerAuthClient();
    const { data, error } = await auth.auth.verifyOtp({
      email,
      token,
      type: "signup",
    });
    if (error) {
      const info = mapAuthError(error, "verifyOtp");
      return NextResponse.json(
        { error: info.message, code: info.code },
        { status: info.status },
      );
    }
    const authUser = data.user;
    if (!authUser?.id) {
      return NextResponse.json(
        { error: "验证码验证失败，请重新获取验证码" },
        { status: 400 },
      );
    }

    const metadata = authUser.user_metadata ?? {};
    const role: Role =
      metadata.pending_role === "teacher" ? "teacher" : "student";
    const pendingInviteCode =
      role === "teacher" &&
      typeof metadata.pending_invite_code === "string" &&
      metadata.pending_invite_code.trim()
        ? metadata.pending_invite_code.trim().toUpperCase()
        : null;

    const db = await getDb();
    const existingRows = await db<ExistingProfileRow[]>`
      SELECT id, role, display_name, email, extra
      FROM profiles
      WHERE auth_user_id = ${authUser.id}
      LIMIT 1
    `;
    const existing = existingRows[0];

    let profileId: number;
    if (existing) {
      const extra =
        existing.extra && typeof existing.extra === "object"
          ? (existing.extra as Record<string, unknown>)
          : {};
      if (extra.registration_status !== "pending_profile") {
        return NextResponse.json(
          { error: "该邮箱已完成注册，请直接登录", code: "already_registered" },
          { status: 409 },
        );
      }
      await db`
        UPDATE profiles
        SET email = ${email}, updated_at = now()
        WHERE id = ${existing.id}
      `;
      if (pendingInviteCode) {
        await updatePendingInviteCode(existing.id, pendingInviteCode);
      }
      profileId = existing.id;
    } else {
      const emailTaken = await db<{ id: number }[]>`
        SELECT id FROM profiles WHERE lower(email) = ${email} LIMIT 1
      `;
      if (emailTaken[0]) {
        return NextResponse.json(
          {
            error: "该邮箱已被其他账号使用，请联系管理员处理",
            code: "email_taken",
          },
          { status: 409 },
        );
      }

      profileId = await db.begin(async (tx) => {
        let username = email;
        const takenUsername = await tx<{ id: number }[]>`
          SELECT id FROM users WHERE username = ${username} LIMIT 1
        `;
        if (takenUsername[0]) {
          username = `${email.split("@")[0]}_${authUser.id.slice(0, 8)}`;
        }
        const takenAgain = await tx<{ id: number }[]>`
          SELECT id FROM users WHERE username = ${username} LIMIT 1
        `;
        if (takenAgain[0]) {
          username = `u_${authUser.id.replace(/-/g, "").slice(0, 16)}`;
        }

        const insertedUsers = await tx<{ id: number }[]>`
          INSERT INTO users (username, password_hash)
          VALUES (${username}, '!supabase-auth')
          RETURNING id
        `;
        const userId = insertedUsers[0].id;

        const extra: Record<string, unknown> = {
          registration_status: "pending_profile",
        };
        if (role === "teacher" && pendingInviteCode) {
          extra.pending_invite_code = pendingInviteCode;
        }

        await tx`
          INSERT INTO profiles (
            id, display_name, role, is_approved, is_active, email,
            auth_user_id, target_score, extra
          )
          VALUES (
            ${userId}, '', ${role}, false, true, ${email},
            ${authUser.id}, ${role === "student" ? 6.5 : null},
            ${tx.json(extra)}
          )
        `;
        return userId;
      });
    }

    const regToken = await issuePendingProfileToken(profileId);
    const res = NextResponse.json({
      ok: true,
      next: "profile",
      email,
      role,
    });
    res.cookies.set(REG_COOKIE, regToken, regCookieOptions);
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
    console.error("[register verify-otp]", err);
    return NextResponse.json(
      { error: "验证码验证失败，请稍后重试" },
      { status: 500 },
    );
  }
}
