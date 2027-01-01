"use client";

import Link from "next/link";
import AdminDashboard from "@/components/admin/admin-dashboard";
import UserMenu from "@/components/user-menu";
import { RequireAuth } from "@/lib/auth-client";

export default function AdminPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-900 sm:p-8">
      <RequireAuth roles={["admin"]}>
        {() => (
          <div className="mx-auto max-w-5xl space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="text-2xl font-bold">管理后台</h1>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href="/student"
                  className="rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100"
                >
                  学生练习
                </Link>
                <Link
                  href="/teacher/classes"
                  className="rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100"
                >
                  班级与作业
                </Link>
                <Link
                  href="/teacher/materials"
                  className="rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100"
                >
                  材料池
                </Link>
                <UserMenu />
              </div>
            </div>

            <AdminDashboard initialUsers={[]} initialInviteCodes={[]} />
          </div>
        )}
      </RequireAuth>
    </main>
  );
}
