"use client";

import Link from "next/link";
import LogoutButton from "@/components/logout-button";
import { RequireAuth } from "@/lib/auth-client";

export default function StudentPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-900 sm:p-8">
      <RequireAuth roles={["student", "teacher", "admin"]}>
        {(user) => (
          <div className="mx-auto max-w-2xl space-y-6">
            {user.role === "admin" && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                <p className="font-medium">
                  管理员视角：当前正在查看并体验学生端
                </p>
                <p className="mt-1 text-xs text-amber-800">
                  管理员可真实进入练习测试，练习会话记录将保存在管理员本人名下，不会写入学生数据。
                  <Link href="/admin" className="ml-1 underline">
                    返回管理后台
                  </Link>
                </p>
              </div>
            )}
            <div className="flex items-center justify-between">
              <h1 className="text-2xl font-bold">学生端 · {user.display_name}</h1>
              <div className="flex items-center gap-2">
                <Link
                  href="/settings"
                  className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
                >
                  个人设置
                </Link>
                <LogoutButton />
              </div>
            </div>

            <p className="text-sm text-slate-500">请选择要进入的模块</p>

            <div className="grid gap-4 sm:grid-cols-3">
              <Link
                href="/student/practice"
                className="block rounded-xl border border-blue-200 bg-white p-5 shadow-sm transition hover:border-blue-400 hover:shadow"
              >
                <div className="text-lg font-semibold text-slate-900">练习</div>
                <p className="mt-2 text-sm text-slate-500">
                  P1 口语主题练习（当前开放）
                </p>
                <p className="mt-4 text-sm font-medium text-blue-600">开始练习 →</p>
              </Link>

              <button
                type="button"
                disabled
                className="block cursor-not-allowed rounded-xl border border-slate-200 bg-slate-100 p-5 text-left opacity-80"
              >
                <div className="flex items-center gap-2">
                  <span className="text-lg font-semibold text-slate-600">考试</span>
                  <span className="rounded bg-slate-200 px-2 py-0.5 text-[11px] text-slate-500">
                    敬请期待
                  </span>
                </div>
                <p className="mt-2 text-sm text-slate-400">后续开放</p>
              </button>

              <button
                type="button"
                disabled
                className="block cursor-not-allowed rounded-xl border border-slate-200 bg-slate-100 p-5 text-left opacity-80"
              >
                <div className="flex items-center gap-2">
                  <span className="text-lg font-semibold text-slate-600">学习</span>
                  <span className="rounded bg-slate-200 px-2 py-0.5 text-[11px] text-slate-500">
                    敬请期待
                  </span>
                </div>
                <p className="mt-2 text-sm text-slate-400">后续开放</p>
              </button>
            </div>
          </div>
        )}
      </RequireAuth>
    </main>
  );
}
