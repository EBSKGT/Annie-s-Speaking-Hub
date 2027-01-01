"use client";

import UserMenu from "@/components/user-menu";
import { BackLink } from "@/components/nav-link";
import PracticeClient from "@/components/practice/practice-client";
import { RequireAuth } from "@/lib/auth-client";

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
            <PracticeClient
              defaultTargetScore={
                typeof user.target_score === "number"
                  ? user.target_score
                  : undefined
              }
            />
          </div>
        )}
      </RequireAuth>
    </main>
  );
}
