import { NextResponse } from "next/server";
import { normalizeEmail, validateEmail } from "@/lib/profile-rules";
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

  try {
    const auth = getServerAuthClient();
    const { error } = await auth.auth.resend({
      type: "signup",
      email,
    });
    if (error) {
      const info = mapAuthError(error, "resend");
      return NextResponse.json(
        { error: info.message, code: info.code },
        { status: info.status },
      );
    }
    return NextResponse.json({
      ok: true,
      message: "验证码已重新发送，请查收邮箱（含垃圾箱）",
    });
  } catch (err) {
    if (isAuthConfigError(err)) {
      return NextResponse.json(
        { error: err.message, code: "auth_not_configured" },
        { status: 503 },
      );
    }
    console.error("[register resend]", err);
    return NextResponse.json(
      { error: "重新发送验证码失败，请稍后重试" },
      { status: 500 },
    );
  }
}
