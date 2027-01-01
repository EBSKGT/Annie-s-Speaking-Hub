import { Suspense } from "react";
import LogoutButton from "@/components/logout-button";
import { requireRole } from "@/lib/auth";

export default function TeacherPage() {
  return (
    <main className="min-h-screen p-8 bg-slate-50 text-slate-900">
      <Suspense
        fallback={<p className="text-slate-500">正在确认登录状态…</p>}
      >
        <TeacherHome />
      </Suspense>
    </main>
  );
}

async function TeacherHome() {
  const user = await requireRole(["teacher", "admin"]);

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">老师端 · {user.display_name}</h1>
        <LogoutButton />
      </div>
      <p className="text-slate-600">
        这里以后显示布置作业和查看提交。
      </p>
    </div>
  );
}
