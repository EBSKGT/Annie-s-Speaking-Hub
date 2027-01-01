"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

type Mode = "login" | "register";
type Role = "student" | "teacher";

export default function Home() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [role, setRole] = useState<Role>("student");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError("");
    setConfirm("");
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError("");

    if (!username.trim() || !password) {
      setError("请填写用户名和密码");
      return;
    }
    if (mode === "register" && password !== confirm) {
      setError("两次输入的密码不一致");
      return;
    }

    setPending(true);
    try {
      const payload =
        mode === "register"
          ? { username, password, role }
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
      router.push(data.user.role === "teacher" ? "/teacher" : "/student");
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
            <>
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

              <div>
                <label htmlFor="role" className="block text-sm mb-1">
                  身份
                </label>
                <select
                  id="role"
                  className="w-full border rounded px-3 py-2"
                  value={role}
                  onChange={(e) => setRole(e.target.value as Role)}
                >
                  <option value="student">学生</option>
                  <option value="teacher">老师</option>
                </select>
              </div>
            </>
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
                : "注册并进入"}
          </button>
        </form>
      </div>
    </main>
  );
}
