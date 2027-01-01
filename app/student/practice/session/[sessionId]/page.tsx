import { Suspense } from "react";
import Link from "next/link";
import PracticeSessionClient from "@/components/practice/practice-session-client";
import { requireRole } from "@/lib/auth";
import { getPracticeSessionDetail } from "@/lib/practice/sessions";

export default function PracticeSessionPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-900 sm:p-8">
      <Suspense fallback={<p className="text-slate-500">正在加载练习…</p>}>
        <SessionView params={params} />
      </Suspense>
    </main>
  );
}

async function SessionView({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const user = await requireRole(["student", "teacher", "admin"]);
  const { sessionId } = await params;
  const detail = await getPracticeSessionDetail(sessionId, user.id);

  if (!detail) {
    return (
      <div className="mx-auto max-w-xl space-y-3 rounded-xl border border-slate-200 bg-white p-6 text-center">
        <p className="text-sm text-slate-700">练习不存在或无权访问</p>
        <Link
          href="/student/practice"
          className="text-sm text-blue-600 hover:underline"
        >
          返回练习首页
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {user.role === "admin" && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-medium">
            管理员视角：当前正在以管理员身份体验学生端练习
          </p>
          <p className="mt-1 text-xs text-amber-800">
            本次练习记录保存在管理员本人名下，不会写入学生数据。
            <Link href="/admin" className="ml-1 underline">
              返回管理后台
            </Link>
          </p>
        </div>
      )}
      <PracticeSessionClient
        userName={user.display_name}
        initialDetail={detail}
      />
    </div>
  );
}
