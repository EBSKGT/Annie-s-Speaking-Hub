"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import SessionReview from "@/components/records/session-review";
import UserMenu from "@/components/user-menu";
import { apiFetch } from "@/lib/api-client";
import { RequireAuth } from "@/lib/auth-client";
import type { PracticeSessionDetail } from "@/lib/practice/types";

function RecordDetail({ id }: { id: string }) {
  const [detail, setDetail] = useState<PracticeSessionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    apiFetch(`/api/practice/sessions/${id}`, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error ?? "记录不存在或无权访问");
        if (active) {
          setDetail(data as PracticeSessionDetail);
          setError("");
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "加载记录失败");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (loading) return <p className="text-sm text-slate-500">正在加载…</p>;
  if (error) {
    return (
      <div className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        <p>{error}</p>
        <Link href="/records/practice" className="text-blue-600 hover:underline">
          返回我的做题记录
        </Link>
      </div>
    );
  }
  if (!detail) return null;
  return (
    <SessionReview
      detail={detail}
      title={
        detail.session.mode === "assignment"
          ? detail.session.assignment_title || "口语作业"
          : "做题记录"
      }
      backHref="/records/practice"
      backLabel="返回记录"
    />
  );
}

function DetailView() {
  const searchParams = useSearchParams();
  const id = searchParams.get("id") ?? "";
  if (!id) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">
        记录不存在
      </div>
    );
  }
  return <RecordDetail id={id} />;
}

export default function PracticeRecordDetailPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-900 sm:p-8">
      <RequireAuth roles={["student", "teacher", "admin"]}>
        {() => (
          <div className="mx-auto max-w-3xl space-y-4">
            <div className="flex justify-end">
              <UserMenu />
            </div>
            <Suspense fallback={<p className="text-sm text-slate-500">正在加载…</p>}>
              <DetailView />
            </Suspense>
          </div>
        )}
      </RequireAuth>
    </main>
  );
}
