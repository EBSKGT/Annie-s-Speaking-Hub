import { Suspense } from "react";
import Link from "next/link";
import LogoutButton from "@/components/logout-button";
import PracticeClient from "@/components/practice/practice-client";
import { requireRole } from "@/lib/auth";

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

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center justify-between">
        <Link
          href="/student"
          className="text-sm text-blue-600 hover:underline"
        >
          ← 返回学生端
        </Link>
        <LogoutButton />
      </div>
      <PracticeClient userName={user.display_name} />
    </div>
  );
}
