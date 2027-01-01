"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import PracticeSessionClient from "@/components/practice/practice-session-client";
import { apiFetch } from "@/lib/api-client";
import { RequireAuth, type AuthUser } from "@/lib/auth-client";
import type { PracticeSessionDetail } from "@/lib/practice/types";

function SessionLoader({ id, user }: { id: string; user: AuthUser }) {
  const [detail, setDetail] = useState<PracticeSessionDetail | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    apiFetch(`/api/practice/sessions/${id}`, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (res.status === 404) {
          if (active) setNotFound(true);
          return;
        }
        if (!res.ok) {
          throw new Error(data.error ?? "加载练习失败，请稍后重试");
        }
        if (active) setDetail(data as PracticeSessionDetail);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : "加载练习失败，请稍后重试",
          );
        }
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (notFound) {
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

  if (error) {
    return (
      <div className="mx-auto max-w-xl space-y-3 rounded-xl border border-red-200 bg-red-50 p-6 text-center">
        <p className="text-sm text-red-700">{error}</p>
        <Link
          href="/student/practice"
          className="text-sm text-blue-600 hover:underline"
        >
          返回练习首页
        </Link>
      </div>
    );
  }

  if (!detail) {
    return <p className="text-slate-500">正在加载练习…</p>;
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

function SessionView() {
  const searchParams = useSearchParams();
  const id = searchParams.get("id") ?? "";
  return (
    <RequireAuth roles={["student", "teacher", "admin"]}>
      {(user) =>
        id ? (
          <SessionLoader key={id} id={id} user={user} />
        ) : (
          <div className="mx-auto max-w-xl space-y-3 rounded-xl border border-slate-200 bg-white p-6 text-center">
            <p className="text-sm text-slate-700">练习不存在或无权访问</p>
            <Link
              href="/student/practice"
              className="text-sm text-blue-600 hover:underline"
            >
              返回练习首页
            </Link>
          </div>
        )
      }
    </RequireAuth>
  );
}

export default function PracticeSessionPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-900 sm:p-8">
      <Suspense fallback={<p className="text-slate-500">正在加载练习…</p>}>
        <SessionView />
      </Suspense>
    </main>
  );
}
