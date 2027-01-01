import { Suspense } from "react";
import Link from "next/link";
import LogoutButton from "@/components/logout-button";
import PracticeClient from "@/components/practice/practice-client";
import { requireRole } from "@/lib/auth";
import { getStudentDefaultTargetScore } from "@/lib/settings";

export default function StudentPracticePage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-900 sm:p-8">
      <Suspense fallback={<p className="text-slate-500">正在确认登录状态…</p>}>
        <PracticeLoader />
      </Suspense>
    </main>
  );
}

async function PracticeLoader() {
  const user = await requireRole(["student", "teacher", "admin"]);
  const defaultTargetScore = await getStudentDefaultTargetScore(user.id);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      {user.role === "admin" && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-medium">
            管理员视角：当前正在以管理员身份体验学生端练习
          </p>
          <p className="mt-1 text-xs text-amber-800">
            本次练习的会话记录会保存在管理员本人名下，不会写入学生数据。
            <Link href="/admin" className="ml-1 underline">
              返回管理后台
            </Link>
          </p>
        </div>
      )}
      <div className="flex items-center justify-between">
        <Link
          href="/student"
          className="text-sm text-blue-600 hover:underline"
        >
          ← 返回学生端
        </Link>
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
      <PracticeClient
        userName={user.display_name}
        defaultTargetScore={defaultTargetScore}
      />
    </div>
  );
}
