"use client";

import { LoadingState } from "@/components/loading-state";
import { useEffect } from "react";
import RegisterCompleteForm from "@/components/auth/register-complete-form";
import { homePathForRole, useAuth } from "@/lib/auth-client";
import { withBase } from "@/lib/base-path";

export default function RegisterCompletePage() {
  const { status, user, error, reload } = useAuth();

  useEffect(() => {
    if (status === "unauthenticated") {
      window.location.replace(withBase("/"));
      return;
    }
    if (
      status === "authenticated" &&
      user &&
      user.registration_status !== "pending_profile"
    ) {
      window.location.replace(withBase(homePathForRole(user.role)));
    }
  }, [status, user]);

  const pending =
    status === "authenticated" &&
    user &&
    user.registration_status === "pending_profile";

  return (
    <main className="min-h-screen flex flex-col items-center justify-center p-8 bg-slate-50 text-slate-900">
      <h1 className="text-2xl font-bold mb-2">完善注册资料</h1>
      <p className="text-slate-600 mb-6">最后一步：设置你的昵称</p>
      {status === "loading" && (
        <LoadingState label="正在确认邮箱验证状态…" />
      )}
      {status === "error" && (
        <div className="w-full max-w-sm rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 space-y-2">
          <p>{error || "登录状态检查失败，请刷新重试"}</p>
          <button
            type="button"
            onClick={() => void reload()}
            className="rounded border border-red-300 bg-white px-3 py-1 text-red-700 hover:bg-red-50"
          >
            重试
          </button>
        </div>
      )}
      {pending && user && (
        <RegisterCompleteForm
          email={user.email ?? ""}
          role={user.role === "teacher" ? "teacher" : "student"}
          defaultDisplayName={user.display_name ?? ""}
        />
      )}
    </main>
  );
}
