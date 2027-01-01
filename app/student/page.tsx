import { Suspense } from "react";
import LogoutButton from "@/components/logout-button";
import { requireRole } from "@/lib/auth";

export default function StudentPage() {
  return (
    <main className="min-h-screen p-8 bg-slate-50 text-slate-900">
      <Suspense
        fallback={<p className="text-slate-500">正在确认登录状态…</p>}
      >
        <StudentHome />
      </Suspense>
    </main>
  );
}

async function StudentHome() {
  const user = await requireRole(["student", "teacher", "admin"]);

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">学生端 · {user.display_name}</h1>
        <LogoutButton />
      </div>
      <p className="text-slate-600">
        这里以后显示你的作业列表和口语提交。
      </p>
    </div>
  );
}
