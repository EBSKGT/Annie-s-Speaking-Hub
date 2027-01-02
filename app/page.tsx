"use client";

import { useEffect, useState, type FormEvent } from "react";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { withBase } from "@/lib/base-path";
import { supabase } from "@/lib/supabase-client";

async function storeSupabaseSession(session: unknown): Promise<void> {
  if (!session || typeof session !== "object") {
    throw new Error("登录接口未返回会话信息，请稍后重试");
  }
  const value = session as {
    access_token?: unknown;
    refresh_token?: unknown;
  };
  if (
    typeof value.access_token !== "string" ||
    typeof value.refresh_token !== "string"
  ) {
    throw new Error("登录接口返回的会话信息不完整，请稍后重试");
  }
  const { error } = await supabase.auth.setSession({
    access_token: value.access_token,
    refresh_token: value.refresh_token,
  });
  if (error) {
    throw new Error(`保存登录状态失败：${error.message}`);
  }
}

type Mode = "login" | "register";
type RegisterStep = "form" | "otp";
type RegisterRole = "student" | "teacher";

const OTP_MIN_LENGTH = 6;
const OTP_MAX_LENGTH = 10;
const OTP_PATTERN = /^\d{6,10}$/;

function homePathForRole(role: string) {
  if (role === "admin") return "/admin";
  if (role === "teacher") return "/teacher";
  return "/student";
}

export default function Home() {
  const [mode, setMode] = useState<Mode>("login");
  const [registerStep, setRegisterStep] = useState<RegisterStep>("form");
  const [registerRole, setRegisterRole] = useState<RegisterRole>("student");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [otp, setOtp] = useState("");
  const [otpEmail, setOtpEmail] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError("");
    setNotice("");
    setRegisterStep("form");
    setOtp("");
    setPassword("");
    setConfirm("");
    setInviteCode("");
    setCooldown(0);
    if (next === "login") {
      setRegisterRole("student");
    }
  };

  async function handleLogin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setNotice("");
    if (!email.trim() || !password) {
      setError("请填写邮箱或昵称和密码");
      return;
    }

    setPending(true);
    try {
      const res = await apiFetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: email.trim(), password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "登录失败，请稍后再试");
        if (data.code === "email_not_confirmed") {
          setNotice(
            "请返回注册流程重新获取验证码并完成邮箱验证，或切换到注册页重新发送验证码。",
          );
        }
        return;
      }
      await storeSupabaseSession(data.session);
      if (data.registrationIncomplete) {
        window.location.assign(withBase(data.next ?? "/register/complete/"));
        return;
      }
      window.location.assign(withBase(homePathForRole(data.user.role)));
    } catch (err) {
      setError(errorMessage(err, "登录失败，请检查网络后重试"));
    } finally {
      setPending(false);
    }
  }

  async function handleRegisterStart(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setNotice("");
    if (!email.trim() || !password) {
      setError("请填写邮箱和密码");
      return;
    }
    if (password !== confirm) {
      setError("两次输入的密码不一致");
      return;
    }
    if (registerRole === "teacher" && !inviteCode.trim()) {
      setError("教师注册需要填写邀请码");
      return;
    }

    setPending(true);
    try {
      const res = await apiFetch("/api/auth/register/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          password,
          role: registerRole,
          ...(registerRole === "teacher"
            ? { inviteCode: inviteCode.trim() }
            : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "发送验证码失败，请稍后再试");
        return;
      }
      setOtpEmail(data.email ?? email.trim().toLowerCase());
      setOtp("");
      setRegisterStep("otp");
      setCooldown(60);
      setNotice(
        data.resent
          ? "该邮箱此前已提交过注册，验证码已重新发送，请查收邮箱后输入验证码。"
          : "验证码已发送，请查收邮箱（含垃圾箱），在下方输入邮件中的数字验证码。",
      );
    } catch (err) {
      setError(errorMessage(err, "发送验证码失败，请稍后再试"));
    } finally {
      setPending(false);
    }
  }

  async function handleVerifyOtp(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const token = otp.trim();
    if (!OTP_PATTERN.test(token)) {
      setError(
        `请输入 ${OTP_MIN_LENGTH}–${OTP_MAX_LENGTH} 位数字验证码（以邮件实际收到的位数为准）`,
      );
      return;
    }
    setPending(true);
    try {
      const res = await apiFetch("/api/auth/register/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: otpEmail, token }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "验证码验证失败，请稍后重试");
        return;
      }
      if (!data.session) {
        switchMode("login");
        setNotice("邮箱验证成功，请使用邮箱和密码登录继续完善注册资料。");
        return;
      }
      await storeSupabaseSession(data.session);
      // 整页跳转以确保登录态生效并清空旧路由缓存
      window.location.assign(withBase("/register/complete/"));
    } catch (err) {
      setError(errorMessage(err, "验证码验证失败，请稍后重试"));
    } finally {
      setPending(false);
    }
  }

  async function handleResend() {
    if (resending || cooldown > 0) return;
    setError("");
    setNotice("");
    setResending(true);
    try {
      const res = await apiFetch("/api/auth/register/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: otpEmail }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "重新发送验证码失败，请稍后重试");
        return;
      }
      setNotice(data.message ?? "验证码已重新发送，请查收邮箱");
      setCooldown(60);
    } catch (err) {
      setError(errorMessage(err, "重新发送验证码失败，请稍后重试"));
    } finally {
      setResending(false);
    }
  }

  return (
    <main className="min-h-screen flex flex-col items-center justify-center p-8 bg-slate-50 text-slate-900">
      <h1 className="text-3xl font-bold mb-2">Annie&apos;s Speaking Hub</h1>
      <p className="text-slate-600 mb-8">雅思口语练习平台</p>

      <div className="w-full max-w-sm bg-white p-6 rounded-lg shadow space-y-4">
        <div className="grid grid-cols-2 gap-2 rounded-md bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => switchMode("login")}
            className={`rounded py-1.5 text-sm font-medium ${
              mode === "login"
                ? "bg-white shadow text-slate-900"
                : "text-slate-500"
            }`}
          >
            登录
          </button>
          <button
            type="button"
            onClick={() => switchMode("register")}
            className={`rounded py-1.5 text-sm font-medium ${
              mode === "register"
                ? "bg-white shadow text-slate-900"
                : "text-slate-500"
            }`}
          >
            注册
          </button>
        </div>

        {mode === "login" && (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label htmlFor="loginEmail" className="block text-sm mb-1">
                邮箱或昵称
              </label>
              <input
                id="loginEmail"
                type="text"
                className="w-full border rounded px-3 py-2"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com 或你的昵称"
                autoComplete="username"
              />
              <p className="mt-1 text-xs text-slate-400">
                昵称重名时请使用邮箱登录。
              </p>
            </div>
            <div>
              <label htmlFor="loginPassword" className="block text-sm mb-1">
                密码
              </label>
              <input
                id="loginPassword"
                type="password"
                className="w-full border rounded px-3 py-2"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="输入密码"
                autoComplete="current-password"
              />
            </div>

            {notice && (
              <p className="text-sm text-blue-700 bg-blue-50 border border-blue-200 rounded px-3 py-2">
                {notice}
              </p>
            )}
            {error && (
              <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={pending}
              className="w-full bg-blue-600 text-white rounded py-2 hover:bg-blue-700 disabled:opacity-60"
            >
              {pending ? "登录中…" : "登录"}
            </button>
          </form>
        )}

        {mode === "register" && registerStep === "form" && (
          <form onSubmit={handleRegisterStart} className="space-y-4">
            <div>
              <label htmlFor="registerEmail" className="block text-sm mb-1">
                邮箱
              </label>
              <input
                id="registerEmail"
                type="email"
                className="w-full border rounded px-3 py-2"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="用于登录和找回密码"
                autoComplete="email"
              />
            </div>
            <div>
              <label htmlFor="registerPassword" className="block text-sm mb-1">
                设置密码
              </label>
              <input
                id="registerPassword"
                type="password"
                className="w-full border rounded px-3 py-2"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="至少 6 位"
                autoComplete="new-password"
              />
            </div>
            <div>
              <label htmlFor="registerConfirm" className="block text-sm mb-1">
                确认密码
              </label>
              <input
                id="registerConfirm"
                type="password"
                className="w-full border rounded px-3 py-2"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="再输入一次密码"
                autoComplete="new-password"
              />
            </div>

            <div>
              <span className="block text-sm mb-1">注册类型</span>
              <div className="grid grid-cols-2 gap-2 rounded-md bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setRegisterRole("student")}
                  className={`rounded py-1.5 text-sm font-medium ${
                    registerRole === "student"
                      ? "bg-white shadow text-slate-900"
                      : "text-slate-500"
                  }`}
                >
                  学生注册
                </button>
                <button
                  type="button"
                  onClick={() => setRegisterRole("teacher")}
                  className={`rounded py-1.5 text-sm font-medium ${
                    registerRole === "teacher"
                      ? "bg-white shadow text-slate-900"
                      : "text-slate-500"
                  }`}
                >
                  教师注册
                </button>
              </div>
              {registerRole === "teacher" && (
                <p className="text-xs text-slate-500 mt-1.5">
                  教师账号需要邀请码，并等待管理员审批通过后才能登录。
                </p>
              )}
            </div>

            {registerRole === "teacher" && (
              <div>
                <label htmlFor="inviteCode" className="block text-sm mb-1">
                  教师邀请码
                </label>
                <input
                  id="inviteCode"
                  className="w-full border rounded px-3 py-2"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder="向管理员获取一次性邀请码"
                  autoComplete="off"
                />
              </div>
            )}

            {error && (
              <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={pending}
              className="w-full bg-blue-600 text-white rounded py-2 hover:bg-blue-700 disabled:opacity-60"
            >
              {pending ? "发送验证码中…" : "发送邮箱验证码"}
            </button>
            <p className="text-xs text-slate-500">
              下一步将向邮箱发送验证码；验证通过后设置昵称完成注册。
            </p>
          </form>
        )}

        {mode === "register" && registerStep === "otp" && (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div>
              <p className="text-sm text-slate-600">
                验证码已发送至 <span className="font-medium">{otpEmail}</span>
              </p>
              <label htmlFor="otp" className="block text-sm mb-1 mt-3">
                邮箱验证码
              </label>
              <input
                id="otp"
                inputMode="numeric"
                maxLength={OTP_MAX_LENGTH}
                className="w-full border rounded px-3 py-2 tracking-widest text-center text-lg"
                value={otp}
                onChange={(e) =>
                  setOtp(
                    e.target.value
                      .replace(/\D/g, "")
                      .slice(0, OTP_MAX_LENGTH),
                  )
                }
                placeholder="请输入邮件中的数字验证码"
                autoComplete="one-time-code"
                aria-describedby="otpHint"
              />
              <p id="otpHint" className="mt-1 text-xs text-slate-400">
                支持 {OTP_MIN_LENGTH}–{OTP_MAX_LENGTH} 位数字（例如 8 位）。
              </p>
            </div>

            {notice && (
              <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded px-3 py-2">
                {notice}
              </p>
            )}
            {error && (
              <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={pending || !OTP_PATTERN.test(otp.trim())}
              className="w-full bg-blue-600 text-white rounded py-2 hover:bg-blue-700 disabled:opacity-60"
            >
              {pending ? "验证中…" : "验证并继续"}
            </button>

            <div className="flex items-center justify-between text-sm">
              <button
                type="button"
                onClick={() => {
                  setRegisterStep("form");
                  setError("");
                  setNotice("");
                }}
                aria-label="返回修改邮箱"
                title="返回修改邮箱"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-5 w-5"
                  aria-hidden="true"
                >
                  <path d="M15 6l-6 6 6 6" />
                </svg>
              </button>
              <button
                type="button"
                onClick={handleResend}
                disabled={resending || cooldown > 0}
                className="text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
              >
                {resending
                  ? "发送中…"
                  : cooldown > 0
                    ? `重新发送（${cooldown}s）`
                    : "重新发送验证码"}
              </button>
            </div>
          </form>
        )}
      </div>
    </main>
  );
}
