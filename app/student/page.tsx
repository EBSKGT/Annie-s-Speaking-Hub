import { Suspense } from "react";
import Link from "next/link";
import LogoutButton from "@/components/logout-button";
import { requireRole } from "@/lib/auth";

export default function StudentPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-900 sm:p-8">
      <Suspense fallback={<p className="text-slate-500">正在确认登录状态…</p>}>
        <StudentHome />
      </Suspense>
    </main>
  );
}

async function StudentHome() {
  const user = await requireRole(["student", "teacher", "admin"]);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">学生端 · {user.display_name}</h1>
        <LogoutButton />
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
  );
}
