"use client";

import Link from "next/link";
import AdminDashboard from "@/components/admin/admin-dashboard";
import LogoutButton from "@/components/logout-button";
import { RequireAuth } from "@/lib/auth-client";

export default function AdminPage() {
  return (
    <main className="min-h-screen p-8 bg-slate-50 text-slate-900">
      <RequireAuth roles={["admin"]}>
        {(user) => (
          <div className="max-w-5xl mx-auto space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-2xl font-bold">管理后台</h1>
                <p className="text-sm text-slate-500">
                  当前管理员：{user.display_name}（{user.username}）
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href="/student"
                  className="text-sm rounded border border-slate-300 px-3 py-1.5 hover:bg-slate-100"
                >
                  学生端
                </Link>
                <Link
                  href="/teacher/materials"
                  className="text-sm rounded border border-slate-300 px-3 py-1.5 hover:bg-slate-100"
                >
                  材料池
                </Link>
                <Link
                  href="/teacher"
                  className="text-sm rounded border border-slate-300 px-3 py-1.5 hover:bg-slate-100"
                >
                  教师端
                </Link>
                <Link
                  href="/settings"
                  className="text-sm rounded border border-slate-300 px-3 py-1.5 hover:bg-slate-100"
                >
                  个人设置
                </Link>
                <LogoutButton />
              </div>
            </div>

            <AdminDashboard initialUsers={[]} initialInviteCodes={[]} />
          </div>
        )}
      </RequireAuth>
    </main>
  );
}
