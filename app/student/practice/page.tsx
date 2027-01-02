"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import UserMenu from "@/components/user-menu";
import { BackLink } from "@/components/nav-link";
import { LoadingState } from "@/components/loading-state";
import PracticeClient from "@/components/practice/practice-client";
import { RequireAuth, type AuthUser } from "@/lib/auth-client";

function PracticeContent({ user }: { user: AuthUser }) {
  const searchParams = useSearchParams();
  const initialPart = searchParams.get("part") === "2" ? 2 : 1;
  return (
    <PracticeClient
      initialPart={initialPart}
      defaultTargetScore={
        typeof user.target_score === "number" ? user.target_score : undefined
      }
    />
  );
}

export default function StudentPracticePage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-900 sm:p-8">
      <RequireAuth roles={["student", "teacher", "admin"]}>
        {(user) => (
          <div className="mx-auto max-w-2xl space-y-4">
            <div className="flex items-center justify-between gap-3">
              <BackLink href="/student" label="返回学生端" />
              <UserMenu />
            </div>
            <Suspense fallback={<LoadingState label="正在加载题目…" />}>
              <PracticeContent user={user} />
            </Suspense>
          </div>
        )}
      </RequireAuth>
    </main>
  );
}
