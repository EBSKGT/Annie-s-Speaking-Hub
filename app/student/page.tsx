"use client";

import Link from "next/link";
import UserMenu from "@/components/user-menu";
import { BackLink, EnterChevron } from "@/components/nav-link";
import { RequireAuth } from "@/lib/auth-client";

export default function StudentPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-900 sm:p-8">
      <RequireAuth roles={["student", "teacher", "admin"]}>
        {(user) => (
          <div className="mx-auto max-w-2xl space-y-6">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                {user.role === "admin" && (
                  <BackLink href="/admin" label="返回管理后台" />
                )}
                {user.role === "teacher" && (
                  <BackLink href="/teacher" label="返回教师端" />
                )}
                <h1 className="text-2xl font-bold">Annie&apos;s Speaking Hub</h1>
              </div>
              <UserMenu />
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <Link
                href="/student/practice"
                className="block rounded-xl border border-blue-200 bg-white p-5 shadow-sm transition hover:border-blue-400 hover:shadow"
              >
                <div className="text-lg font-semibold text-slate-900">练习</div>
                <div className="mt-4 flex justify-end">
                  <EnterChevron />
                </div>
              </Link>

              <button
                type="button"
                disabled
                className="block cursor-not-allowed rounded-xl border border-slate-200 bg-slate-100 p-5 text-left opacity-70"
              >
                <span className="text-lg font-semibold text-slate-500">考试</span>
              </button>

              <button
                type="button"
                disabled
                className="block cursor-not-allowed rounded-xl border border-slate-200 bg-slate-100 p-5 text-left opacity-70"
              >
                <span className="text-lg font-semibold text-slate-500">学习</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-3">
              <Link
                href="/student/classes"
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm text-slate-700 hover:border-blue-300 hover:text-blue-700"
              >
                我的班级
              </Link>
              <Link
                href="/records/homework"
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm text-slate-700 hover:border-blue-300 hover:text-blue-700"
              >
                我的作业记录
              </Link>
              <Link
                href="/records/practice"
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm text-slate-700 hover:border-blue-300 hover:text-blue-700"
              >
                我的做题记录
              </Link>
            </div>
          </div>
        )}
      </RequireAuth>
    </main>
  );
}
