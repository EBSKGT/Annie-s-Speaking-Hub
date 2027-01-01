"use client";

import Link from "next/link";
import LogoutButton from "@/components/logout-button";
import { RequireAuth } from "@/lib/auth-client";

export default function TeacherPage() {
  return (
    <main className="min-h-screen p-8 bg-slate-50 text-slate-900">
      <RequireAuth roles={["teacher", "admin"]}>
        {(user) => (
          <div className="max-w-2xl mx-auto space-y-4">
            <div className="flex items-center justify-between">
              <h1 className="text-2xl font-bold">老师端 · {user.display_name}</h1>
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
            <p className="text-slate-600">
              这里以后显示布置作业和查看提交。
            </p>
            <div className="flex gap-3 pt-2">
              <Link
                href="/teacher/materials"
                className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700"
              >
                进入材料池
              </Link>
            </div>
          </div>
        )}
      </RequireAuth>
    </main>
  );
}
