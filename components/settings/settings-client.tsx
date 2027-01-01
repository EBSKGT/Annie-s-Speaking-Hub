"use client";

import Link from "next/link";
import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import LogoutButton from "@/components/logout-button";
import { apiFetch } from "@/lib/api-client";

type Role = "student" | "teacher" | "admin";

type SettingsProfile = {
  id: number;
  username: string;
  display_name: string;
  real_name: string | null;
  role: Role;
  is_approved: boolean;
  is_active: boolean;
  email: string | null;
  avatar_url: string | null;
  target_score: number | null;
  class_name: string | null;
  auth_user_id: string | null;
};

function roleLabel(role: Role): string {
  if (role === "teacher") return "教师";
  if (role === "admin") return "管理员";
  return "学生";
}

function StatusMessage({
  tone,
  children,
}: {
  tone: "success" | "error" | "pending";
  children: string;
}) {
  const cls =
    tone === "success"
      ? "text-green-700 bg-green-50 border-green-200"
      : tone === "error"
        ? "text-red-600 bg-red-50 border-red-200"
        : "text-amber-800 bg-amber-50 border-amber-200";
  return (
    <p className={`text-sm rounded px-3 py-2 border ${cls}`}>{children}</p>
  );
}

export default function SettingsClient({
  profile,
  homePath,
}: {
  profile: SettingsProfile;
  homePath: string;
}) {
  // 头像
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [avatarUrl, setAvatarUrl] = useState(profile.avatar_url);
  const [avatarPending, setAvatarPending] = useState(false);
  const [avatarMessage, setAvatarMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  // 基本信息
  const [displayName, setDisplayName] = useState(profile.display_name ?? "");
  const [realName, setRealName] = useState(profile.real_name ?? "");
  const [infoPending, setInfoPending] = useState(false);
  const [infoMessage, setInfoMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  // 目标分数
  const [targetScore, setTargetScore] = useState(
    typeof profile.target_score === "number" ? profile.target_score : 6.5,
  );
  const [scorePending, setScorePending] = useState(false);
  const [scoreMessage, setScoreMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  // 邮箱
  const [email, setEmail] = useState(profile.email ?? "");
  const [newEmail, setNewEmail] = useState("");
  const [emailPassword, setEmailPassword] = useState("");
  const [emailPending, setEmailPending] = useState(false);
  const [emailMessage, setEmailMessage] = useState<{
    tone: "success" | "error" | "pending";
    text: string;
  } | null>(null);

  // 密码
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordPending, setPasswordPending] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  async function handleAvatarChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setAvatarMessage(null);
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setAvatarMessage({ tone: "error", text: "仅支持 JPG、PNG、WebP 图片" });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setAvatarMessage({ tone: "error", text: "图片大小不能超过 2MB" });
      return;
    }
    setAvatarPending(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await apiFetch("/api/settings/avatar", {
        method: "POST",
        body: form,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAvatarMessage({
          tone: "error",
          text: data.error ?? "头像上传失败，请稍后重试",
        });
        return;
      }
      setAvatarUrl(data.avatar_url ?? null);
      setAvatarMessage({ tone: "success", text: "头像已更新" });
    } catch {
      setAvatarMessage({
        tone: "error",
        text: "网络异常，头像上传失败，请稍后重试",
      });
    } finally {
      setAvatarPending(false);
    }
  }

  async function handleSaveInfo(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setInfoMessage(null);
    if (!displayName.trim()) {
      setInfoMessage({ tone: "error", text: "请填写昵称" });
      return;
    }
    if (displayName.includes("@")) {
      setInfoMessage({
        tone: "error",
        text: "昵称不能包含 @ 符号（用于区分邮箱登录）",
      });
      return;
    }
    setInfoPending(true);
    try {
      const res = await apiFetch("/api/settings/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          display_name: displayName.trim(),
          real_name: realName.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setInfoMessage({
          tone: "error",
          text: data.error ?? "保存失败，请稍后重试",
        });
        return;
      }
      setDisplayName(data.profile?.display_name ?? displayName.trim());
      setRealName(data.profile?.real_name ?? realName.trim());
      setInfoMessage({ tone: "success", text: "基本信息已保存" });
    } catch {
      setInfoMessage({
        tone: "error",
        text: "网络异常，保存失败，请稍后重试",
      });
    } finally {
      setInfoPending(false);
    }
  }

  async function handleSaveTargetScore() {
    setScoreMessage(null);
    setScorePending(true);
    try {
      const res = await apiFetch("/api/settings/target-score", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target_score: targetScore }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setScoreMessage({
          tone: "error",
          text: data.error ?? "保存目标分数失败，请稍后重试",
        });
        return;
      }
      setScoreMessage({
        tone: "success",
        text: `默认目标分数已保存为 ${data.target_score} 分`,
      });
    } catch {
      setScoreMessage({
        tone: "error",
        text: "网络异常，保存失败，请稍后重试",
      });
    } finally {
      setScorePending(false);
    }
  }

  async function handleChangeEmail(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setEmailMessage(null);
    if (!newEmail.trim()) {
      setEmailMessage({ tone: "error", text: "请输入新邮箱" });
      return;
    }
    if (!emailPassword) {
      setEmailMessage({ tone: "error", text: "请输入当前密码" });
      return;
    }
    setEmailPending(true);
    try {
      const res = await apiFetch("/api/settings/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: newEmail.trim(),
          current_password: emailPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEmailMessage({
          tone: "error",
          text: data.error ?? "修改邮箱失败，请稍后重试",
        });
        return;
      }
      if (data.status === "success") {
        setEmail(data.email ?? newEmail.trim());
        setEmailMessage({
          tone: "success",
          text: data.message ?? "邮箱修改成功",
        });
        setNewEmail("");
        setEmailPassword("");
        return;
      }
      setEmailMessage({
        tone: "pending",
        text:
          data.message ??
          "确认邮件已发送至新邮箱，请点击邮件中的链接完成修改。",
      });
      setEmailPassword("");
    } catch {
      setEmailMessage({
        tone: "error",
        text: "网络异常，修改邮箱失败，请稍后重试",
      });
    } finally {
      setEmailPending(false);
    }
  }

  async function handleChangePassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPasswordMessage(null);
    if (!currentPassword) {
      setPasswordMessage({ tone: "error", text: "请输入当前密码" });
      return;
    }
    if (newPassword.length < 6) {
      setPasswordMessage({ tone: "error", text: "新密码至少需要 6 位" });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordMessage({ tone: "error", text: "两次输入的新密码不一致" });
      return;
    }
    setPasswordPending(true);
    try {
      const res = await apiFetch("/api/settings/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPasswordMessage({
          tone: "error",
          text: data.error ?? "密码修改失败，请稍后重试",
        });
        return;
      }
      setPasswordMessage({
        tone: "success",
        text: data.message ?? "密码修改成功",
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch {
      setPasswordMessage({
        tone: "error",
        text: "网络异常，密码修改失败，请稍后重试",
      });
    } finally {
      setPasswordPending(false);
    }
  }

  const showTargetScore = profile.role === "student" || profile.role === "admin";

  function stepTargetScore(delta: number) {
    setTargetScore((prev) => {
      const next = Math.min(9, Math.max(0, Math.round((prev + delta) * 2) / 2));
      return next;
    });
    setScoreMessage(null);
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">个人设置</h1>
          <p className="mt-1 text-sm text-slate-500">
            管理头像、基本资料、邮箱、密码
            {showTargetScore ? "与默认目标分数" : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href={homePath}
            className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
          >
            返回
          </Link>
          <LogoutButton />
        </div>
      </div>

      {/* 头像 */}
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-base font-semibold text-slate-800">头像</h2>
        <div className="flex items-center gap-4">
          {avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={avatarUrl}
              alt="当前头像"
              className="h-20 w-20 rounded-full border border-slate-200 object-cover"
            />
          ) : (
            <div className="flex h-20 w-20 items-center justify-center rounded-full border border-slate-200 bg-slate-100 text-2xl font-semibold text-slate-400">
              {(profile.display_name || profile.username || "?").slice(0, 1)}
            </div>
          )}
          <div className="space-y-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={handleAvatarChange}
            />
            <button
              type="button"
              disabled={avatarPending}
              onClick={() => fileInputRef.current?.click()}
              className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {avatarPending ? "上传中…" : avatarUrl ? "更换头像" : "上传头像"}
            </button>
            <p className="text-xs text-slate-400">支持 JPG / PNG / WebP，不超过 2MB</p>
          </div>
        </div>
        {avatarMessage && (
          <StatusMessage tone={avatarMessage.tone}>
            {avatarMessage.text}
          </StatusMessage>
        )}
      </section>

      {/* 基本信息 */}
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-base font-semibold text-slate-800">基本信息</h2>
        <div className="grid gap-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-600 sm:grid-cols-2">
          <p>
            登录账号：<span className="font-medium">{profile.username}</span>
          </p>
          <p>
            身份：<span className="font-medium">{roleLabel(profile.role)}</span>
          </p>
          <p>
            当前邮箱：
            <span className="font-medium">{email || "未绑定"}</span>
          </p>
          {profile.class_name && (
            <p>
              班级：<span className="font-medium">{profile.class_name}</span>
            </p>
          )}
        </div>
        <form onSubmit={handleSaveInfo} className="space-y-3">
          <div>
            <label htmlFor="settingsDisplayName" className="mb-1 block text-sm">
              昵称
            </label>
            <input
              id="settingsDisplayName"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              placeholder="显示在平台中的名字"
            />
          </div>
          <div>
            <label htmlFor="settingsRealName" className="mb-1 block text-sm">
              真实姓名（选填）
            </label>
            <input
              id="settingsRealName"
              value={realName}
              onChange={(e) => setRealName(e.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              placeholder="后续班级系统使用，可暂不填写"
            />
          </div>
          {infoMessage && (
            <StatusMessage tone={infoMessage.tone}>
              {infoMessage.text}
            </StatusMessage>
          )}
          <button
            type="submit"
            disabled={infoPending}
            className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {infoPending ? "保存中…" : "保存基本信息"}
          </button>
        </form>
      </section>

      {/* 目标分数 */}
      {showTargetScore && (
        <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-base font-semibold text-slate-800">
            默认目标分数
          </h2>
          <p className="text-sm text-slate-500">
            开始练习时会默认使用这里的分数，也可以在开始前临时调整本次目标分数。
          </p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => stepTargetScore(-0.5)}
              disabled={targetScore <= 0}
              aria-label="降低 0.5 分"
              className="h-9 w-9 rounded border border-slate-300 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              −
            </button>
            <input
              type="range"
              min={0}
              max={9}
              step={0.5}
              value={targetScore}
              onChange={(e) => {
                setTargetScore(Number(e.target.value));
                setScoreMessage(null);
              }}
              className="flex-1 accent-blue-600"
              aria-label="默认目标分数"
            />
            <button
              type="button"
              onClick={() => stepTargetScore(0.5)}
              disabled={targetScore >= 9}
              aria-label="提高 0.5 分"
              className="h-9 w-9 rounded border border-slate-300 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              +
            </button>
            <span className="w-16 text-right text-lg font-semibold text-blue-700">
              {targetScore.toFixed(1)} 分
            </span>
          </div>
          <div className="flex justify-between text-xs text-slate-400">
            <span>0</span>
            <span>4.5</span>
            <span>9</span>
          </div>
          {scoreMessage && (
            <StatusMessage tone={scoreMessage.tone}>
              {scoreMessage.text}
            </StatusMessage>
          )}
          <button
            type="button"
            onClick={handleSaveTargetScore}
            disabled={scorePending}
            className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {scorePending ? "保存中…" : "保存默认目标分数"}
          </button>
        </section>
      )}

      {/* 修改邮箱 */}
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-base font-semibold text-slate-800">修改邮箱</h2>
        <p className="text-sm text-slate-500">
          修改邮箱后，Supabase 会向新邮箱发送确认邮件，点击邮件中的链接后生效。
        </p>
        <form onSubmit={handleChangeEmail} className="space-y-3">
          <div>
            <label htmlFor="settingsNewEmail" className="mb-1 block text-sm">
              新邮箱
            </label>
            <input
              id="settingsNewEmail"
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              placeholder="name@example.com"
              autoComplete="email"
            />
          </div>
          <div>
            <label htmlFor="settingsEmailPassword" className="mb-1 block text-sm">
              当前密码（用于验证身份）
            </label>
            <input
              id="settingsEmailPassword"
              type="password"
              value={emailPassword}
              onChange={(e) => setEmailPassword(e.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              autoComplete="current-password"
            />
          </div>
          {emailMessage && (
            <StatusMessage tone={emailMessage.tone}>
              {emailMessage.text}
            </StatusMessage>
          )}
          <button
            type="submit"
            disabled={emailPending}
            className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {emailPending ? "提交中…" : "修改邮箱"}
          </button>
        </form>
      </section>

      {/* 修改密码 */}
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-base font-semibold text-slate-800">修改密码</h2>
        <form onSubmit={handleChangePassword} className="space-y-3">
          <div>
            <label htmlFor="settingsCurrentPassword" className="mb-1 block text-sm">
              当前密码
            </label>
            <input
              id="settingsCurrentPassword"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              autoComplete="current-password"
            />
          </div>
          <div>
            <label htmlFor="settingsNewPassword" className="mb-1 block text-sm">
              新密码（至少 6 位）
            </label>
            <input
              id="settingsNewPassword"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              autoComplete="new-password"
            />
          </div>
          <div>
            <label htmlFor="settingsConfirmPassword" className="mb-1 block text-sm">
              确认新密码
            </label>
            <input
              id="settingsConfirmPassword"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              autoComplete="new-password"
            />
          </div>
          {passwordMessage && (
            <StatusMessage tone={passwordMessage.tone}>
              {passwordMessage.text}
            </StatusMessage>
          )}
          <button
            type="submit"
            disabled={passwordPending}
            className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {passwordPending ? "提交中…" : "修改密码"}
          </button>
        </form>
      </section>
    </div>
  );
}
