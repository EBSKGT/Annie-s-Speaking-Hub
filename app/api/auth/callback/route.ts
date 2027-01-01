import { NextResponse } from "next/server";
import { isDbNotConfiguredError } from "@/lib/db";
import { normalizeEmail, validateEmail } from "@/lib/profile-rules";
import { updateProfileEmailByAuthUserId } from "@/lib/settings";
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
  const accessToken =
    typeof body.access_token === "string" ? body.access_token : "";
  const refreshToken =
    typeof body.refresh_token === "string" ? body.refresh_token : "";
  if (!accessToken || !refreshToken) {
    return NextResponse.json(
      { error: "确认链接无效或已过期，请返回个人设置重新发送确认邮件" },
      { status: 400 },
    );
  }

  try {
    const auth = getServerAuthClient();
    const sessionResult = await auth.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    if (sessionResult.error) {
      const info = mapAuthError(sessionResult.error, "callback");
      return NextResponse.json(
        { error: info.message, code: info.code },
        { status: info.status },
      );
    }
    let user = sessionResult.data.user;
    if (!user) {
      const userResult = await auth.auth.getUser();
      user = userResult.data.user ?? null;
    }
    if (!user?.id || !user.email) {
      return NextResponse.json(
        { error: "无法读取确认后的账号邮箱，请返回个人设置重试" },
        { status: 400 },
      );
    }
    const email = normalizeEmail(user.email);
    const emailError = validateEmail(email);
    if (emailError) {
      return NextResponse.json({ error: emailError }, { status: 400 });
    }
    const updatedCount = await updateProfileEmailByAuthUserId({
      authUserId: user.id,
      email,
    });
    if (updatedCount === 0) {
      return NextResponse.json(
        { error: "未找到对应的账号资料，请联系管理员" },
        { status: 404 },
      );
    }
    return NextResponse.json({ ok: true, email });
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
    console.error("[auth callback POST]", err);
    return NextResponse.json(
      { error: "邮箱确认失败，请返回个人设置重试" },
      { status: 500 },
    );
  }
}
