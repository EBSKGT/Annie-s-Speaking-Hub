"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import PracticeSessionClient from "@/components/practice/practice-session-client";
import UserMenu from "@/components/user-menu";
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
          throw new Error(data.error ?? "加载失败，请稍后重试");
        }
        if (active) setDetail(data as PracticeSessionDetail);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "加载失败，请稍后重试");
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
          返回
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
          返回
        </Link>
      </div>
    );
  }

  if (!detail) {
    return <p className="text-slate-500">正在加载…</p>;
  }

  return (
    <PracticeSessionClient userName={user.display_name} initialDetail={detail} />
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
              返回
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
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex justify-end">
          <UserMenu />
        </div>
        <Suspense fallback={<p className="text-slate-500">正在加载…</p>}>
          <SessionView />
        </Suspense>
      </div>
    </main>
  );
}
