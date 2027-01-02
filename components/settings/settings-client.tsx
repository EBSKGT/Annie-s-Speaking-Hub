"use client";

import Link from "next/link";
import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import UserMenu from "@/components/user-menu";
import { GearIcon, UserIcon } from "@/components/icons";
import { BackLink } from "@/components/nav-link";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { useAuth } from "@/lib/auth-client";
import { withBase } from "@/lib/base-path";
import { supabase } from "@/lib/supabase-client";
import {
  THEMES,
  applyTheme,
  clearThemePendingSync,
  markThemePendingSync,
  normalizeTheme,
  type ThemeId,
} from "@/lib/theme";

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
  theme: string | null;
};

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
    <p className={`rounded border px-3 py-2 text-sm ${cls}`}>{children}</p>
  );
}

export default function SettingsClient({
  profile,
  homePath,
}: {
  profile: SettingsProfile;
  homePath: string;
}) {
  const { reload } = useAuth();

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

  // 主题
  const [theme, setThemeState] = useState<ThemeId>(() =>
    normalizeTheme(profile.theme),
  );
  const [themePending, setThemePending] = useState(false);
  const [themeMessage, setThemeMessage] = useState<{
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

  // 注销账号
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deletePending, setDeletePending] = useState(false);
  const [deleteError, setDeleteError] = useState("");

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
      await reload();
    } catch (err) {
      setAvatarMessage({
        tone: "error",
        text: errorMessage(err, "头像上传失败，请稍后重试"),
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
      setInfoMessage({ tone: "error", text: "昵称不能包含 @ 符号" });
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
      setInfoMessage({ tone: "success", text: "已保存" });
      await reload();
    } catch (err) {
      setInfoMessage({
        tone: "error",
        text: errorMessage(err, "保存失败，请稍后重试"),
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
      const saved = Number(data.target_score);
      if (Number.isFinite(saved)) setTargetScore(saved);
      setScoreMessage({
        tone: "success",
        text: `已保存为 ${Number(data.target_score).toFixed(1)} 分`,
      });
      await reload();
    } catch (err) {
      setScoreMessage({
        tone: "error",
        text: errorMessage(err, "保存失败，请稍后重试"),
      });
    } finally {
      setScorePending(false);
    }
  }

  async function handleThemeChange(next: ThemeId) {
    if (themePending || next === theme) return;
    setThemeState(next);
    applyTheme(next);
    setThemeMessage(null);
    setThemePending(true);
    try {
      const res = await apiFetch("/api/settings/theme", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ theme: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        markThemePendingSync();
        setThemeMessage({
          tone: "error",
          text: `主题已在本地生效，但云端保存失败：${
            data.error ?? "未知原因"
          }`,
        });
        return;
      }
      clearThemePendingSync();
      setThemeMessage({ tone: "success", text: "主题已保存" });
      await reload();
    } catch (err) {
      markThemePendingSync();
      setThemeMessage({
        tone: "error",
        text: `主题已在本地生效，但云端保存失败：${errorMessage(
          err,
          "未知原因",
        )}`,
      });
    } finally {
      setThemePending(false);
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
        await reload();
        return;
      }
      setEmailMessage({
        tone: "pending",
        text: data.message ?? "确认邮件已发送至新邮箱，请点击链接完成修改。",
      });
      setEmailPassword("");
    } catch (err) {
      setEmailMessage({
        tone: "error",
        text: errorMessage(err, "修改邮箱失败，请稍后重试"),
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
    } catch (err) {
      setPasswordMessage({
        tone: "error",
        text: errorMessage(err, "密码修改失败，请稍后重试"),
      });
    } finally {
      setPasswordPending(false);
    }
  }

  async function handleDeleteAccount() {
    setDeleteError("");
    if (!deletePassword) {
      setDeleteError("请输入当前密码");
      return;
    }
    if (deleteConfirmText.trim() !== "注销账号") {
      setDeleteError("请输入“注销账号”完成二次确认");
      return;
    }
    setDeletePending(true);
    try {
      const res = await apiFetch("/api/settings/delete-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          current_password: deletePassword,
          confirm_text: deleteConfirmText.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDeleteError(data.error ?? "账号注销失败，请稍后重试");
        return;
      }
      try {
        await apiFetch("/api/auth/logout", { method: "POST" });
      } catch {
        // 账号已删除，忽略退出接口异常
      }
      await supabase.auth.signOut().catch(() => {});
      window.location.assign(withBase("/"));
    } catch (err) {
      setDeleteError(errorMessage(err, "账号注销失败，请稍后重试"));
    } finally {
      setDeletePending(false);
    }
  }

  const showTargetScore =
    profile.role === "student" ||
    profile.role === "teacher" ||
    profile.role === "admin";

  function stepTargetScore(delta: number) {
    setTargetScore((prev) => {
      const next = Math.min(9, Math.max(0, Math.round((prev + delta) * 2) / 2));
      return next;
    });
    setScoreMessage(null);
  }

  const sectionClass = "space-y-3 rounded-xl border border-slate-200 bg-white p-4";

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <GearIcon className="h-5 w-5 text-slate-500" />
          <h1 className="text-xl font-bold">个人设置</h1>
        </div>
        <div className="flex items-center gap-2">
          <BackLink href={homePath} label="返回" />
          <UserMenu />
        </div>
      </div>

      {/* 头像与昵称 */}
      <section className={sectionClass}>
        <div className="flex items-center gap-4">
          {avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={avatarUrl}
              alt="头像"
              className="h-16 w-16 rounded-full border border-slate-200 object-cover"
            />
          ) : (
            <span className="flex h-16 w-16 items-center justify-center rounded-full border border-slate-200 bg-slate-100 text-slate-400">
              <UserIcon className="h-7 w-7" />
            </span>
          )}
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={avatarPending}
              className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              {avatarPending ? "上传中…" : "更换头像"}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => void handleAvatarChange(e)}
            />
          </div>
        </div>
        {avatarMessage && (
          <StatusMessage tone={avatarMessage.tone}>
            {avatarMessage.text}
          </StatusMessage>
        )}

        <form onSubmit={(e) => void handleSaveInfo(e)} className="space-y-3 border-t border-slate-100 pt-3">
          <div>
            <label className="mb-1 block text-sm text-slate-600">昵称</label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={40}
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-sm text-slate-600">
              真实姓名（选填）
            </label>
            <input
              type="text"
              value={realName}
              onChange={(e) => setRealName(e.target.value)}
              maxLength={40}
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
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
            {infoPending ? "保存中…" : "保存"}
          </button>
        </form>
      </section>

      {/* 目标分数 */}
      {showTargetScore && (
        <section className={sectionClass}>
          <h2 className="text-sm font-semibold text-slate-800">目标分数</h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => stepTargetScore(-0.5)}
              disabled={targetScore <= 0 || scorePending}
              className="h-9 w-9 rounded border border-slate-300 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              −
            </button>
            <span className="w-20 text-center text-2xl font-bold text-blue-700">
              {targetScore.toFixed(1)}
            </span>
            <button
              type="button"
              onClick={() => stepTargetScore(0.5)}
              disabled={targetScore >= 9 || scorePending}
              className="h-9 w-9 rounded border border-slate-300 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              +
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
              className="min-w-40 flex-1 accent-blue-600"
              aria-label="目标分数"
            />
          </div>
          {scoreMessage && (
            <StatusMessage tone={scoreMessage.tone}>
              {scoreMessage.text}
            </StatusMessage>
          )}
          <button
            type="button"
            onClick={() => void handleSaveTargetScore()}
            disabled={scorePending}
            className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {scorePending ? "保存中…" : "保存目标分数"}
          </button>
        </section>
      )}

      {/* 主题配色 */}
      <section className={sectionClass}>
        <h2 className="text-sm font-semibold text-slate-800">主题配色</h2>
        <div className="grid gap-2 sm:grid-cols-3">
          {THEMES.map((item) => {
            const active = item.id === theme;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => void handleThemeChange(item.id)}
                disabled={themePending}
                className={`flex items-center gap-2 rounded-lg border p-3 text-left text-sm disabled:opacity-60 ${
                  active
                    ? "border-blue-500 bg-blue-50 text-blue-800"
                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                }`}
              >
                <span className="flex shrink-0 overflow-hidden rounded-full border border-slate-200">
                  {item.colors.map((color) => (
                    <span
                      key={color}
                      className="h-4 w-4"
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </span>
                <span className="font-medium">{item.label}</span>
                {active && <span className="ml-auto text-xs text-blue-600">✓</span>}
              </button>
            );
          })}
        </div>
        {themeMessage && (
          <StatusMessage tone={themeMessage.tone}>
            {themeMessage.text}
          </StatusMessage>
        )}
      </section>

      {/* 记录入口 */}
      <section className={sectionClass}>
        <h2 className="text-sm font-semibold text-slate-800">我的记录</h2>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/records/practice"
            className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
          >
            我的做题记录
          </Link>
          <Link
            href="/records/homework"
            className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
          >
            我的作业记录
          </Link>
        </div>
      </section>

      {/* 邮箱与密码 */}
      <section className={sectionClass}>
        <h2 className="text-sm font-semibold text-slate-800">邮箱</h2>
        <p className="text-xs text-slate-500">当前邮箱：{email || "未绑定"}</p>
        <form onSubmit={(e) => void handleChangeEmail(e)} className="space-y-2">
          <input
            type="email"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            placeholder="新邮箱"
            className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="password"
            value={emailPassword}
            onChange={(e) => setEmailPassword(e.target.value)}
            placeholder="当前密码"
            className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
          />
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

      <section className={sectionClass}>
        <h2 className="text-sm font-semibold text-slate-800">密码</h2>
        <form
          onSubmit={(e) => void handleChangePassword(e)}
          className="space-y-2"
        >
          <input
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="当前密码"
            className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="新密码（至少 6 位）"
            className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="确认新密码"
            className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
          />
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

      {/* 账号注销 */}
      <section className="space-y-3 rounded-xl border border-red-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-red-700">注销账号</h2>
        <p className="text-xs text-slate-500">
          注销后账号、练习记录与作业提交将被永久删除，无法恢复。
        </p>
        <button
          type="button"
          onClick={() => {
            setDeleteError("");
            setDeletePassword("");
            setDeleteConfirmText("");
            setDeleteOpen(true);
          }}
          className="rounded border border-red-300 bg-white px-4 py-2 text-sm text-red-700 hover:bg-red-50"
        >
          注销账号
        </button>
      </section>

      {deleteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="注销账号"
          onClick={() => {
            if (!deletePending) setDeleteOpen(false);
          }}
        >
          <div
            className="w-full max-w-sm space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-lg"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 className="text-base font-semibold text-slate-900">
              确定要注销账号吗？
            </h2>
            <p className="text-sm text-slate-600">
              此操作不可恢复。请输入当前密码，并输入“注销账号”确认。
            </p>
            <input
              type="password"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              placeholder="当前密码"
              disabled={deletePending}
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="text"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="请输入：注销账号"
              disabled={deletePending}
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
            />
            {deleteError && (
              <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {deleteError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteOpen(false)}
                disabled={deletePending}
                className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteAccount()}
                disabled={deletePending}
                className="rounded bg-red-600 px-3 py-1.5 text-sm text-white hover:bg-red-700 disabled:opacity-60"
              >
                {deletePending ? "注销中…" : "确认注销"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
