"use client";

import { LoadingState } from "@/components/loading-state";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import UserMenu from "@/components/user-menu";
import { apiFetch } from "@/lib/api-client";
import { BackLink } from "@/components/nav-link";
import { RequireAuth, homePathForRole } from "@/lib/auth-client";
import {
  DIRECTION_LABELS,
  type HomeworkListItem,
} from "@/lib/classes-types";

const STATUS_LABELS: Record<HomeworkListItem["status"], string> = {
  pending: "待完成",
  submitted: "已提交",
  graded: "已批改",
};

const STATUS_CLASS: Record<HomeworkListItem["status"], string> = {
  pending: "bg-amber-50 text-amber-700 border-amber-200",
  submitted: "bg-blue-50 text-blue-700 border-blue-200",
  graded: "bg-green-50 text-green-700 border-green-200",
};

function formatTime(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function HomeworkList({ homePath }: { homePath: string }) {
  const searchParams = useSearchParams();
  const classId = searchParams.get("class_id") ?? "";
  const [items, setItems] = useState<HomeworkListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      const query = classId ? `?class_id=${encodeURIComponent(classId)}` : "";
      apiFetch(`/api/homework${query}`, { cache: "no-store" })
        .then(async (res) => {
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error ?? "加载作业记录失败");
          if (active) {
            setItems((data.items as HomeworkListItem[]) ?? []);
            setError("");
          }
        })
        .catch((err) => {
          if (active) {
            setError(err instanceof Error ? err.message : "加载作业记录失败");
          }
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [classId]);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <BackLink href={homePath} label="返回" />
          <h1 className="text-xl font-bold">我的作业记录</h1>
        </div>
        <UserMenu />
      </div>

      {classId && (
        <Link
          href="/records/homework"
          className="inline-block text-sm text-blue-600 hover:underline"
        >
          查看全部班级作业
        </Link>
      )}

      {loading && <LoadingState label="正在加载作业记录…" />}
      {!loading && error && (
        <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {!loading && !error && items.length === 0 && (
        <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          <p>暂无作业</p>
          <Link href="/student/classes" className="text-blue-600 hover:underline">
            加入班级
          </Link>
        </div>
      )}
      {!loading && !error && items.length > 0 && (
        <div className="space-y-3">
          {items.map((item) => (
            <Link
              key={item.id}
              href={`/records/homework/detail/?id=${item.id}`}
              className="block space-y-2 rounded-xl border border-slate-200 bg-white p-4 transition hover:border-blue-300"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-medium text-slate-900">{item.title}</div>
                  <div className="text-xs text-slate-500">
                    {item.class_name} · {DIRECTION_LABELS[item.direction]} · 共{" "}
                    {item.total_questions} 题
                  </div>
                </div>
                <span
                  className={`rounded border px-2 py-0.5 text-xs ${STATUS_CLASS[item.status]}`}
                >
                  {STATUS_LABELS[item.status]}
                </span>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                {item.due_at && <span>截止 {formatTime(item.due_at)}</span>}
                {item.average_band != null && (
                  <span>平均 {Number(item.average_band).toFixed(1)} 分</span>
                )}
                {item.status === "pending" && item.draft_session_id && (
                  <span className="text-amber-600">有草稿待继续</span>
                )}
                {item.status === "submitted" && (
                  <span>已提交 {formatTime(item.submitted_at)}</span>
                )}
                {item.status === "graded" && (
                  <span>已批改 {formatTime(item.submitted_at)}</span>
                )}
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export default function HomeworkRecordsPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-900 sm:p-8">
      <RequireAuth roles={["student", "teacher", "admin"]}>
        {(user) => (
          <Suspense fallback={<LoadingState label="正在加载作业记录…" />}>
            <HomeworkList homePath={homePathForRole(user.role)} />
          </Suspense>
        )}
      </RequireAuth>
    </main>
  );
}
