"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch, errorMessage } from "@/lib/api-client";
import type {
  AdminUserRole,
  AdminUserRow,
  TeacherInviteCodeRow,
} from "@/lib/admin-types";

const ROLE_LABELS: Record<AdminUserRole, string> = {
  student: "学生",
  teacher: "老师",
  admin: "管理员",
};

function formatDate(value: string | null): string {
  return value ? value.slice(0, 10) : "—";
}

function inviteStatus(code: TeacherInviteCodeRow): {
  label: string;
  className: string;
} {
  if (!code.is_active) {
    return { label: "已停用", className: "bg-slate-100 text-slate-500" };
  }
  if (code.expires_at && new Date(code.expires_at).getTime() < Date.now()) {
    return { label: "已过期", className: "bg-slate-100 text-slate-500" };
  }
  if (code.used_count >= code.max_uses) {
    return { label: "已用完", className: "bg-slate-100 text-slate-500" };
  }
  return { label: "可用", className: "bg-green-100 text-green-700" };
}

export default function AdminDashboard({
  initialUsers,
  initialInviteCodes,
}: {
  initialUsers: AdminUserRow[];
  initialInviteCodes: TeacherInviteCodeRow[];
}) {
  const [users, setUsers] = useState(initialUsers);
  const [inviteCodes, setInviteCodes] = useState(initialInviteCodes);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState("");
  const [busyUserId, setBusyUserId] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [latestCode, setLatestCode] = useState("");
  const [copied, setCopied] = useState(false);

  const pendingCount = users.filter((u) => !u.is_approved).length;
  const pendingTeachers = users.filter(
    (u) => u.role === "teacher" && !u.is_approved && u.is_active,
  );

  const refreshAll = useCallback(async () => {
    setRefreshing(true);
    try {
      const [usersRes, codesRes] = await Promise.all([
        apiFetch("/api/admin/users", { cache: "no-store" }),
        apiFetch("/api/admin/invite-codes", { cache: "no-store" }),
      ]);
      const usersData = await usersRes.json().catch(() => ({}));
      const codesData = await codesRes.json().catch(() => ({}));
      if (!usersRes.ok) {
        throw new Error(usersData.error ?? "刷新用户列表失败");
      }
      if (!codesRes.ok) {
        throw new Error(codesData.error ?? "刷新邀请码失败");
      }
      setUsers(Array.isArray(usersData.users) ? usersData.users : []);
      setInviteCodes(
        Array.isArray(codesData.inviteCodes) ? codesData.inviteCodes : [],
      );
      setLastRefreshedAt(new Date().toLocaleTimeString());
    } catch (err) {
      setError(err instanceof Error ? err.message : "刷新失败，请稍后重试");
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    // 首次进入以及切回页面/浏览器前进后退时自动刷新，避免看到过期的待审批列表
    const timer = window.setTimeout(() => {
      void refreshAll();
    }, 0);
    const onFocus = () => {
      void refreshAll();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") void refreshAll();
    };
    const onPageShow = () => {
      void refreshAll();
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refreshAll]);

  async function approveUser(id: number) {
    setError("");
    setBusyUserId(id);
    try {
      const res = await apiFetch(`/api/admin/users/${id}/approve`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "审批失败，请稍后再试");
        return;
      }
      setUsers((prev) =>
        prev.map((u) => (u.id === id ? { ...u, is_approved: true } : u)),
      );
      await refreshAll();
    } catch (err) {
      setError(errorMessage(err, "审批失败，请稍后重试"));
    } finally {
      setBusyUserId(null);
    }
  }

  async function createInviteCode() {
    setError("");
    setCopied(false);
    setCreating(true);
    try {
      const res = await apiFetch("/api/admin/invite-codes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "生成邀请码失败，请稍后再试");
        return;
      }
      const created: TeacherInviteCodeRow = data.inviteCode;
      setInviteCodes((prev) => [created, ...prev]);
      setLatestCode(created.code);
      void refreshAll();
    } catch (err) {
      setError(errorMessage(err, "生成邀请码失败，请稍后重试"));
    } finally {
      setCreating(false);
    }
  }

  async function copyLatestCode() {
    if (!latestCode) return;
    try {
      await navigator.clipboard.writeText(latestCode);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
          {error}
        </p>
      )}

      <section className="bg-white rounded-lg shadow p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">待审批教师申请</h2>
            <p className="text-sm text-slate-500">
              {pendingTeachers.length > 0
                ? `有 ${pendingTeachers.length} 个教师账号等待审批`
                : "暂无待审批的教师申请"}
            </p>
          </div>
          <div className="flex items-center gap-3">
            {lastRefreshedAt && (
              <span className="text-xs text-slate-400">
                最近刷新：{lastRefreshedAt}
              </span>
            )}
            <button
              type="button"
              onClick={() => void refreshAll()}
              disabled={refreshing}
              className="rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 disabled:opacity-60"
            >
              {refreshing ? "刷新中…" : "刷新列表"}
            </button>
          </div>
        </div>

        {pendingTeachers.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-slate-500 border-b">
                <tr>
                  <th className="py-2 pr-3 font-medium">用户名</th>
                  <th className="py-2 pr-3 font-medium">姓名</th>
                  <th className="py-2 pr-3 font-medium">注册日期</th>
                  <th className="py-2 font-medium">操作</th>
                </tr>
              </thead>
              <tbody>
                {pendingTeachers.map((u) => (
                  <tr key={u.id} className="border-b last:border-b-0">
                    <td className="py-2 pr-3 font-medium">{u.username}</td>
                    <td className="py-2 pr-3">{u.display_name}</td>
                    <td className="py-2 pr-3 text-slate-500">
                      {formatDate(u.created_at)}
                    </td>
                    <td className="py-2">
                      <button
                        type="button"
                        onClick={() => approveUser(u.id)}
                        disabled={busyUserId === u.id}
                        className="rounded bg-blue-600 px-3 py-1 text-xs text-white hover:bg-blue-700 disabled:opacity-60"
                      >
                        {busyUserId === u.id ? "处理中…" : "审批通过"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-slate-400">
            新教师使用邀请码注册后会出现在这里。
          </p>
        )}
      </section>

      <section className="bg-white rounded-lg shadow p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold">用户管理</h2>
            <p className="text-sm text-slate-500">
              共 {users.length} 个用户
              {pendingCount > 0 ? `，其中 ${pendingCount} 个待审批` : ""}
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-slate-500 border-b">
              <tr>
                <th className="py-2 pr-3 font-medium">用户名</th>
                <th className="py-2 pr-3 font-medium">姓名</th>
                <th className="py-2 pr-3 font-medium">角色</th>
                <th className="py-2 pr-3 font-medium">状态</th>
                <th className="py-2 pr-3 font-medium">注册日期</th>
                <th className="py-2 font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-b last:border-b-0">
                  <td className="py-2 pr-3 font-medium">{u.username}</td>
                  <td className="py-2 pr-3">{u.display_name}</td>
                  <td className="py-2 pr-3">{ROLE_LABELS[u.role]}</td>
                  <td className="py-2 pr-3">
                    {!u.is_active ? (
                      <span className="inline-block rounded px-2 py-0.5 text-xs bg-slate-100 text-slate-500">
                        已停用
                      </span>
                    ) : u.is_approved ? (
                      <span className="inline-block rounded px-2 py-0.5 text-xs bg-green-100 text-green-700">
                        已通过
                      </span>
                    ) : (
                      <span className="inline-block rounded px-2 py-0.5 text-xs bg-yellow-100 text-yellow-700">
                        待审批
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-slate-500">
                    {formatDate(u.created_at)}
                  </td>
                  <td className="py-2">
                    {u.is_approved ? (
                      <span className="text-slate-400">—</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => approveUser(u.id)}
                        disabled={busyUserId === u.id}
                        className="rounded bg-blue-600 px-3 py-1 text-xs text-white hover:bg-blue-700 disabled:opacity-60"
                      >
                        {busyUserId === u.id ? "处理中…" : "审批通过"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {users.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-400">
                    暂无用户
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="bg-white rounded-lg shadow p-5 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold">教师邀请码</h2>
            <p className="text-sm text-slate-500">
              教师注册时填写，注册后仍需在此审批通过才能登录。默认一次性、7 天有效。
            </p>
          </div>
          <button
            type="button"
            onClick={createInviteCode}
            disabled={creating}
            className="shrink-0 rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {creating ? "生成中…" : "生成邀请码"}
          </button>
        </div>

        {latestCode && (
          <div className="flex items-center gap-3 rounded border border-blue-200 bg-blue-50 px-4 py-3">
            <span className="text-sm text-blue-700">新邀请码：</span>
            <code className="text-lg font-bold tracking-wider text-blue-900">
              {latestCode}
            </code>
            <button
              type="button"
              onClick={copyLatestCode}
              className="ml-auto rounded border border-blue-300 bg-white px-2.5 py-1 text-xs text-blue-700 hover:bg-blue-100"
            >
              {copied ? "已复制" : "复制"}
            </button>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-slate-500 border-b">
              <tr>
                <th className="py-2 pr-3 font-medium">邀请码</th>
                <th className="py-2 pr-3 font-medium">使用次数</th>
                <th className="py-2 pr-3 font-medium">使用者</th>
                <th className="py-2 pr-3 font-medium">有效期至</th>
                <th className="py-2 pr-3 font-medium">状态</th>
                <th className="py-2 font-medium">创建日期</th>
              </tr>
            </thead>
            <tbody>
              {inviteCodes.map((c) => {
                const status = inviteStatus(c);
                const uses = c.used_by ?? [];
                return (
                  <tr key={c.id} className="border-b last:border-b-0">
                    <td className="py-2 pr-3 font-mono font-medium">{c.code}</td>
                    <td className="py-2 pr-3">
                      {c.used_count} / {c.max_uses}
                    </td>
                    <td className="py-2 pr-3 text-slate-500">
                      {uses.length > 0 ? (
                        <div className="space-y-0.5">
                          {uses.map((use) => (
                            <div key={use.user_id}>
                              {use.display_name}（{use.username}）·
                              {formatDate(use.used_at)}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <span className="text-slate-400">尚未使用</span>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-slate-500">
                      {formatDate(c.expires_at)}
                    </td>
                    <td className="py-2 pr-3">
                      <span
                        className={`inline-block rounded px-2 py-0.5 text-xs ${status.className}`}
                      >
                        {status.label}
                      </span>
                    </td>
                    <td className="py-2 text-slate-500">
                      {formatDate(c.created_at)}
                    </td>
                  </tr>
                );
              })}
              {inviteCodes.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-400">
                    暂无邀请码
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
