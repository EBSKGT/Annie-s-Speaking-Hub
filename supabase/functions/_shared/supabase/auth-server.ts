import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.121.0";

export class AuthConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthConfigError";
  }
}

export function isAuthConfigError(err: unknown): err is AuthConfigError {
  return err instanceof AuthConfigError;
}

function supabaseUrl(): string | undefined {
  return (
    Deno.env.get("NEXT_PUBLIC_SUPABASE_URL")?.trim() ||
    Deno.env.get("SUPABASE_URL")?.trim()
  );
}

/**
 * 服务端 Supabase Auth 客户端（anon key）。
 * Edge Functions 运行时自动注入 SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY。
 */
export function getServerAuthClient(): SupabaseClient {
  const url = supabaseUrl();
  const key =
    Deno.env.get("SUPABASE_ANON_KEY")?.trim() ||
    Deno.env.get("NEXT_PUBLIC_SUPABASE_ANON_KEY")?.trim() ||
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim();
  if (!url || !key) {
    throw new AuthConfigError(
      "Supabase Auth 未配置：缺少 SUPABASE_URL 或 SUPABASE_ANON_KEY",
    );
  }
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export function getServerAuthAdminClient(): SupabaseClient {
  const url = supabaseUrl();
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim();
  if (!url || !serviceKey) {
    throw new AuthConfigError(
      "Supabase Admin 未配置：缺少 SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY",
    );
  }
  return createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export type AuthErrorInfo = {
  code: string;
  status: number;
  message: string;
};

type AuthErrorLike = {
  code?: string;
  message?: string;
  status?: number;
  name?: string;
  cause?: unknown;
};

function rawInfo(error: unknown): {
  code: string;
  message: string;
  status?: number;
  name: string;
} {
  const err = (error ?? {}) as AuthErrorLike;
  return {
    code: typeof err.code === "string" ? err.code : "",
    message: typeof err.message === "string" ? err.message : "",
    status: typeof err.status === "number" ? err.status : undefined,
    name: typeof err.name === "string" ? err.name : "",
  };
}

function isRateLimit(code: string, message: string): boolean {
  return (
    code === "over_request_rate_limit" ||
    code === "over_email_send_rate_limit" ||
    code === "over_sms_send_rate_limit" ||
    /rate limit|too many requests|for security purposes/i.test(message)
  );
}

function isEmailSendFailure(message: string): boolean {
  return /error sending|smtp|confirmation email|email transport|failed to send/i.test(
    message,
  );
}

function isNetworkFailure(name: string, message: string): boolean {
  return (
    name === "TypeError" ||
    name === "AuthRetryableFetchError" ||
    /fetch failed|network|timeout|timed out|ECONNRESET|ENOTFOUND|ETIMEDOUT/i.test(
      message,
    )
  );
}

/** 把 Supabase Auth 错误转换成可直接展示的中文信息 */
export function mapAuthError(
  error: unknown,
  context:
    | "signIn"
    | "signUp"
    | "verifyOtp"
    | "resend"
    | "updateEmail"
    | "updatePassword"
    | "callback" = "signIn",
): AuthErrorInfo {
  const { code, message, status, name } = rawInfo(error);
  const lowerCode = code.toLowerCase();
  const lowerMsg = message.toLowerCase();

  if (isNetworkFailure(name, message)) {
    return {
      code: "auth_unavailable",
      status: 503,
      message: "认证服务连接失败或超时，请检查网络后稍后重试",
    };
  }
  if (isRateLimit(lowerCode, lowerMsg)) {
    return {
      code: "rate_limited",
      status: 429,
      message: "操作过于频繁或验证码发送已达上限，请稍后再试",
    };
  }
  if (isEmailSendFailure(lowerMsg)) {
    return {
      code: "email_send_failed",
      status: 502,
      message:
        "验证码/确认邮件发送失败：Supabase 邮件服务异常或达到频率限制，请稍后重试；若持续失败请配置自定义 SMTP",
    };
  }

  if (
    lowerCode === "invalid_credentials" ||
    /invalid login credentials/i.test(lowerMsg)
  ) {
    return {
      code: "invalid_credentials",
      status: 401,
      message: context === "signIn" ? "邮箱或密码错误" : "当前密码不正确",
    };
  }
  if (
    lowerCode === "email_not_confirmed" ||
    /email not confirmed/i.test(lowerMsg)
  ) {
    return {
      code: "email_not_confirmed",
      status: 403,
      message: "邮箱尚未验证，请先完成邮箱验证码验证",
    };
  }
  if (
    lowerCode === "user_already_exists" ||
    lowerCode === "email_exists" ||
    /already registered|already been registered/i.test(lowerMsg)
  ) {
    return {
      code: "user_already_exists",
      status: 409,
      message: "该邮箱已注册，请直接登录",
    };
  }
  if (
    lowerCode === "otp_expired" ||
    lowerCode === "invalid_otp" ||
    lowerCode === "verify_failed" ||
    /token has expired|invalid otp|incorrect.*code|otp.*invalid/i.test(
      lowerMsg,
    )
  ) {
    return {
      code: "otp_invalid",
      status: 400,
      message: "验证码错误或已过期，请重新获取",
    };
  }
  if (lowerCode === "email_address_invalid" || /invalid email/i.test(lowerMsg)) {
    return {
      code: "email_invalid",
      status: 400,
      message: "邮箱格式不正确",
    };
  }
  if (
    lowerCode === "email_address_not_authorized" ||
    /email address.*not authorized/i.test(lowerMsg)
  ) {
    return {
      code: "email_not_authorized",
      status: 400,
      message: "该邮箱域名不允许注册，请联系管理员检查 Supabase Auth 配置",
    };
  }
  if (
    lowerCode === "otp_disabled" ||
    /otp.*disabled|otp.*not enabled/i.test(lowerMsg)
  ) {
    return {
      code: "otp_disabled",
      status: 503,
      message: "Supabase Auth 未启用邮箱验证码（OTP）登录/注册，请联系管理员检查配置",
    };
  }
  if (
    lowerCode === "weak_password" ||
    /password.*(weak|least|short)/i.test(lowerMsg)
  ) {
    return {
      code: "weak_password",
      status: 400,
      message: "密码过于简单，请使用至少 6 位且不易猜测的密码",
    };
  }
  if (
    lowerCode === "same_password" ||
    /same as the old password/i.test(lowerMsg)
  ) {
    return {
      code: "same_password",
      status: 400,
      message: "新密码不能与当前密码相同",
    };
  }
  if (
    lowerCode === "email_provider_disabled" ||
    lowerCode === "signup_disabled" ||
    /signups not allowed|email provider.*disabled/i.test(lowerMsg)
  ) {
    return {
      code: "email_disabled",
      status: 503,
      message: "当前未开放邮箱注册/登录，请联系管理员检查 Supabase Auth 配置",
    };
  }
  if (lowerCode === "user_not_found") {
    return {
      code: "user_not_found",
      status: 404,
      message: "认证账号不存在，请重新注册或联系管理员",
    };
  }
  if (
    lowerCode === "email_change_not_allowed" ||
    /email change/i.test(lowerMsg)
  ) {
    return {
      code: "email_change_failed",
      status: 400,
      message:
        "邮箱修改请求失败：请确认新邮箱未被占用，且 Supabase Auth 已允许修改邮箱",
    };
  }
  if (lowerCode === "validation_failed" || status === 422) {
    return {
      code: "validation_failed",
      status: 400,
      message: "提交的信息未通过校验，请检查邮箱和密码格式",
    };
  }

  return {
    code: lowerCode || "auth_error",
    status: 502,
    message:
      context === "verifyOtp"
        ? "验证码验证失败，请重试或重新获取验证码"
        : context === "resend"
          ? "重新发送验证码失败，请稍后重试"
          : "认证服务调用失败，请稍后重试",
  };
}
