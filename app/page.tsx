"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

type Mode = "login" | "register";
type RegisterRole = "student" | "teacher";

function homePathForRole(role: string) {
  if (role === "admin") return "/admin";
  if (role === "teacher") return "/teacher";
  return "/student";
}

export default function Home() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("login");
  const [registerRole, setRegisterRole] = useState<RegisterRole>("student");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError("");
    setConfirm("");
    if (next === "login") {
      setRegisterRole("student");
      setInviteCode("");
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError("");
    setNotice("");

    if (!username.trim() || !password) {
      setError("请填写用户名和密码");
      return;
    }
    if (mode === "register") {
      if (password !== confirm) {
        setError("两次输入的密码不一致");
        return;
      }
      if (registerRole === "teacher" && !inviteCode.trim()) {
        setError("教师注册需要填写邀请码");
        return;
      }
    }

    setPending(true);
    try {
      const payload =
        mode === "register"
          ? {
              username,
              password,
              display_name: displayName,
              ...(registerRole === "teacher"
                ? { role: "teacher", inviteCode: inviteCode.trim() }
                : {}),
            }
          : { username, password };

      const res = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "操作失败，请稍后再试");
        return;
      }

      if (data.pendingApproval) {
        setNotice("注册成功！教师账号需要管理员审批，通过后即可登录。");
        setMode("login");
        setRegisterRole("student");
        setInviteCode("");
        setPassword("");
        setConfirm("");
        setDisplayName("");
        return;
      }

      router.push(homePathForRole(data.user.role));
    } catch {
      setError("网络异常，请检查网络后重试");
    } finally {
      setPending(false);
    }
  };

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

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="username" className="block text-sm mb-1">
              用户名
            </label>
            <input
              id="username"
              className="w-full border rounded px-3 py-2"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="3–20 位字母、数字或下划线"
              autoComplete="username"
            />
          </div>

          {mode === "register" && (
            <>
              <div>
                <label htmlFor="displayName" className="block text-sm mb-1">
                  姓名（选填）
                </label>
                <input
                  id="displayName"
                  className="w-full border rounded px-3 py-2"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="用于老师查看作业，可稍后填写"
                  autoComplete="name"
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
            </>
          )}

          <div>
            <label htmlFor="password" className="block text-sm mb-1">
              密码
            </label>
            <input
              id="password"
              type="password"
              className="w-full border rounded px-3 py-2"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === "register" ? "至少 6 位" : "输入密码"}
              autoComplete={
                mode === "register" ? "new-password" : "current-password"
              }
            />
          </div>

          {mode === "register" && (
            <div>
              <label htmlFor="confirm" className="block text-sm mb-1">
                确认密码
              </label>
              <input
                id="confirm"
                type="password"
                className="w-full border rounded px-3 py-2"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="再输入一次密码"
                autoComplete="new-password"
              />
            </div>
          )}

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
            disabled={pending}
            className="w-full bg-blue-600 text-white rounded py-2 hover:bg-blue-700 disabled:opacity-60"
          >
            {pending
              ? "请稍候…"
              : mode === "login"
                ? "登录"
                : registerRole === "teacher"
                  ? "注册老师账号"
                  : "注册并进入"}
          </button>
        </form>
      </div>
    </main>
  );
}
