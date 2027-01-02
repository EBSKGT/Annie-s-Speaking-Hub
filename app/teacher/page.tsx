"use client";

import Link from "next/link";
import UserMenu from "@/components/user-menu";
import { BackLink, EnterChevron } from "@/components/nav-link";
import { RequireAuth } from "@/lib/auth-client";

export default function TeacherPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-900 sm:p-8">
      <RequireAuth roles={["teacher", "admin"]}>
        {(user) => (
          <div className="mx-auto max-w-2xl space-y-6">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                {user.role === "admin" && (
                  <BackLink href="/admin" label="返回管理后台" />
                )}
                <h1 className="text-2xl font-bold">教学管理</h1>
              </div>
              <UserMenu />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Link
                href="/teacher/classes"
                className="block rounded-xl border border-blue-200 bg-white p-5 shadow-sm transition hover:border-blue-400 hover:shadow"
              >
                <div className="text-lg font-semibold text-slate-900">
                  班级与作业
                </div>
                <div className="mt-4 flex justify-end">
                  <EnterChevron />
                </div>
              </Link>
              <Link
                href="/teacher/materials"
                className="block rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-blue-400 hover:shadow"
              >
                <div className="text-lg font-semibold text-slate-900">
                  材料池
                </div>
                <div className="mt-4 flex justify-end">
                  <EnterChevron />
                </div>
              </Link>
              <Link
                href="/student"
                className="block rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-blue-400 hover:shadow"
              >
                <div className="text-lg font-semibold text-slate-900">
                  学生端
                </div>
                <div className="mt-4 flex justify-end">
                  <EnterChevron />
                </div>
              </Link>
            </div>
          </div>
        )}
      </RequireAuth>
    </main>
  );
}
