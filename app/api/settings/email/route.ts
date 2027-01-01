import { NextResponse } from "next/server";
import { requireApiRoles } from "@/lib/api-auth";
import { isDbNotConfiguredError } from "@/lib/db";
import { normalizeEmail, validateEmail } from "@/lib/profile-rules";
import {
  getProfileEmailBinding,
  updateProfileEmailByAuthUserId,
} from "@/lib/settings";
import {
  getServerAuthClient,
  isAuthConfigError,
  mapAuthError,
} from "@/lib/supabase/auth-server";

export async function POST(request: Request) {
  const guard = await requireApiRoles(["student", "teacher", "admin"]);
  if ("response" in guard) return guard.response;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "请求格式不正确" }, { status: 400 });
  }

  const newEmail = normalizeEmail(body.email);
  const emailError = validateEmail(newEmail);
  if (emailError) {
    return NextResponse.json({ error: emailError }, { status: 400 });
  }
  const currentPassword = body.current_password;
  if (typeof currentPassword !== "string" || !currentPassword) {
    return NextResponse.json({ error: "请输入当前密码" }, { status: 400 });
  }

  try {
    const binding = await getProfileEmailBinding(guard.user.id);
    if (!binding?.email || !binding.auth_user_id) {
      return NextResponse.json(
        {
          error: "该账号尚未绑定邮箱认证，请联系管理员处理",
          code: "auth_not_bound",
        },
        { status: 409 },
      );
    }
    if (binding.email.toLowerCase() === newEmail) {
      return NextResponse.json(
        { error: "新邮箱与当前邮箱相同" },
        { status: 400 },
      );
    }

    const { getDb } = await import("@/lib/db");
    const db = await getDb();
    const taken = await db<{ id: number }[]>`
      SELECT id FROM profiles
      WHERE lower(email) = ${newEmail} AND id <> ${guard.user.id}
      LIMIT 1
    `;
    if (taken[0]) {
      return NextResponse.json(
        { error: "该邮箱已被其他账号使用", code: "email_taken" },
        { status: 409 },
      );
    }

    const auth = getServerAuthClient();
    const signIn = await auth.auth.signInWithPassword({
      email: binding.email,
      password: currentPassword,
    });
    if (signIn.error) {
      const info = mapAuthError(signIn.error, "updateEmail");
      return NextResponse.json(
        {
          error:
            info.code === "invalid_credentials"
              ? "当前密码错误"
              : info.message,
          code: info.code,
        },
        { status: info.status },
      );
    }

    const siteUrl =
      process.env.NEXT_PUBLIC_SITE_URL?.trim() || new URL(request.url).origin;
    const updated = await auth.auth.updateUser(
      { email: newEmail },
      { emailRedirectTo: `${siteUrl}/auth/callback` },
    );
    if (updated.error) {
      const info = mapAuthError(updated.error, "updateEmail");
      return NextResponse.json(
        { error: info.message, code: info.code },
        { status: info.status },
      );
    }

    const authUser = updated.data.user;
    if (
      authUser?.email?.toLowerCase() === newEmail &&
      !authUser.new_email
    ) {
      await updateProfileEmailByAuthUserId({
        authUserId: binding.auth_user_id,
        email: newEmail,
      });
      return NextResponse.json({
        ok: true,
        status: "success",
        email: newEmail,
        message: "邮箱修改成功",
      });
    }

    return NextResponse.json({
      ok: true,
      status: "pending",
      email: newEmail,
      message:
        "确认邮件已发送至新邮箱，请点击邮件中的链接完成修改；修改完成前当前邮箱仍然有效。",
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
    console.error("[settings email POST]", err);
    return NextResponse.json(
      { error: "修改邮箱失败，请稍后再试" },
      { status: 500 },
    );
  }
}
