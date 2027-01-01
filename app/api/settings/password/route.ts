import { NextResponse } from "next/server";
import { requireApiRoles } from "@/lib/api-auth";
import { isDbNotConfiguredError } from "@/lib/db";
import { validatePassword } from "@/lib/profile-rules";
import { getProfileEmailBinding } from "@/lib/settings";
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

  const currentPassword = body.current_password;
  if (typeof currentPassword !== "string" || !currentPassword) {
    return NextResponse.json({ error: "请输入当前密码" }, { status: 400 });
  }
  const newPasswordError = validatePassword(body.new_password);
  if (newPasswordError) {
    return NextResponse.json({ error: newPasswordError }, { status: 400 });
  }
  const newPassword = body.new_password as string;
  if (newPassword === currentPassword) {
    return NextResponse.json(
      { error: "新密码不能与当前密码相同" },
      { status: 400 },
    );
  }

  try {
    const binding = await getProfileEmailBinding(guard.user.id);
    if (!binding?.email || !binding.auth_user_id) {
      return NextResponse.json(
        {
          error: "该账号尚未绑定邮箱认证，无法修改密码，请联系管理员",
          code: "auth_not_bound",
        },
        { status: 409 },
      );
    }

    const auth = getServerAuthClient();
    const signIn = await auth.auth.signInWithPassword({
      email: binding.email,
      password: currentPassword,
    });
    if (signIn.error) {
      const info = mapAuthError(signIn.error, "updatePassword");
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

    const updated = await auth.auth.updateUser({ password: newPassword });
    if (updated.error) {
      const info = mapAuthError(updated.error, "updatePassword");
      return NextResponse.json(
        { error: info.message, code: info.code },
        { status: info.status },
      );
    }

    return NextResponse.json({ ok: true, message: "密码修改成功" });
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
    console.error("[settings password POST]", err);
    return NextResponse.json(
      { error: "修改密码失败，请稍后再试" },
      { status: 500 },
    );
  }
}
