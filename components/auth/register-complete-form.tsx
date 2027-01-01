"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
type Role = "student" | "teacher" | "admin";

function roleLabel(role: Role): string {
  if (role === "teacher") return "教师";
  if (role === "admin") return "管理员";
  return "学生";
}

export default function RegisterCompleteForm({
  email,
  role,
  defaultDisplayName,
}: {
  email: string;
  role: Role;
  defaultDisplayName: string;
}) {
  const [displayName, setDisplayName] = useState(defaultDisplayName ?? "");
  const [realName, setRealName] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [teacherDone, setTeacherDone] = useState("");
  const [notice, setNotice] = useState("");

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setNotice("");
    if (!displayName.trim()) {
      setError("请填写昵称");
      return;
    }
    if (!realName.trim()) {
      setError("请填写真实姓名");
      return;
    }

    setPending(true);
    try {
      const res = await fetch("/api/auth/register/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          display_name: displayName.trim(),
          real_name: realName.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "保存注册资料失败，请稍后重试");
        return;
      }
      if (data.pendingApproval) {
        setTeacherDone(
          data.message ??
            "注册完成！教师账号需要管理员审批，通过后请使用邮箱和密码登录。",
        );
        return;
      }
      setNotice("注册成功，正在进入学生端…");
      // 整页跳转以同步服务端登录态并清空旧路由缓存
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/student");
    } catch {
      setError("网络异常，请检查网络后重试");
    } finally {
      setPending(false);
    }
  }

  if (teacherDone) {
    return (
      <div className="w-full max-w-sm bg-white p-6 rounded-lg shadow space-y-4">
        <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded px-3 py-2">
          {teacherDone}
        </p>
        <Link
          href="/"
          className="block text-center w-full bg-blue-600 text-white rounded py-2 hover:bg-blue-700"
        >
          返回登录
        </Link>
      </div>
    );
  }

  return (
    <div className="w-full max-w-sm bg-white p-6 rounded-lg shadow space-y-4">
      <div className="text-sm text-slate-600 space-y-1 bg-slate-50 rounded p-3">
        <p>
          邮箱：<span className="font-medium">{email}</span>
        </p>
        <p>
          身份：<span className="font-medium">{roleLabel(role)}</span>（只读）
        </p>
        {role === "teacher" && (
          <p className="text-xs text-slate-500">
            提交后教师账号需等待管理员审批，通过后才能登录。
          </p>
        )}
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="displayName" className="block text-sm mb-1">
            昵称
          </label>
          <input
            id="displayName"
            className="w-full border rounded px-3 py-2"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="显示在平台中的名字"
            autoComplete="nickname"
          />
        </div>
        <div>
          <label htmlFor="realName" className="block text-sm mb-1">
            真实姓名
          </label>
          <input
            id="realName"
            className="w-full border rounded px-3 py-2"
            value={realName}
            onChange={(e) => setRealName(e.target.value)}
            placeholder="用于老师查看作业和班级管理"
            autoComplete="name"
          />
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
          disabled={pending}
          className="w-full bg-blue-600 text-white rounded py-2 hover:bg-blue-700 disabled:opacity-60"
        >
          {pending
            ? "提交中…"
            : role === "teacher"
              ? "完成注册（等待审批）"
              : "完成注册并进入"}
        </button>
      </form>
    </div>
  );
}
