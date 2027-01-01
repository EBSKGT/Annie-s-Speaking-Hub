"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import UserMenu from "@/components/user-menu";
import { apiFetch } from "@/lib/api-client";
import { RequireAuth, homePathForRole } from "@/lib/auth-client";
import type { PracticeHistoryItem } from "@/lib/practice/types";

function formatTime(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function PracticeRecordsPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-900 sm:p-8">
      <RequireAuth roles={["student", "teacher", "admin"]}>
        {(user) => <RecordsList homePath={homePathForRole(user.role)} />}
      </RequireAuth>
    </main>
  );
}

function RecordsList({ homePath }: { homePath: string }) {
  const [items, setItems] = useState<PracticeHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    apiFetch("/api/records/practice", { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error ?? "加载做题记录失败");
        if (active) {
          setItems((data.items as PracticeHistoryItem[]) ?? []);
          setError("");
        }
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : "加载做题记录失败，请稍后重试",
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href={homePath}
            className="text-sm text-blue-600 hover:underline"
          >
            ← 返回
          </Link>
          <h1 className="text-xl font-bold">我的做题记录</h1>
        </div>
        <UserMenu />
      </div>

      {loading && <p className="text-sm text-slate-500">正在加载…</p>}
      {!loading && error && (
        <div className="space-y-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setReloadKey((v) => v + 1);
            }}
            className="rounded border border-red-300 bg-white px-3 py-1 text-red-700"
          >
            重试
          </button>
        </div>
      )}
      {!loading && !error && items.length === 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          暂无做题记录
        </div>
      )}
      {!loading && !error && items.length > 0 && (
        <div className="space-y-3">
          {items.map((item) => (
            <Link
              key={item.id}
              href={`/records/practice/detail/?id=${item.id}`}
              className="block space-y-2 rounded-xl border border-slate-200 bg-white p-4 transition hover:border-blue-300"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-slate-900">
                  {item.mode === "assignment"
                    ? item.assignment_title || "口语作业"
                    : "自由练习"}
                </span>
                <span className="text-xs text-slate-500">
                  {formatTime(item.completed_at ?? item.started_at)}
                </span>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                <span>
                  {item.topic_titles.length > 0
                    ? item.topic_titles.join("、")
                    : "—"}
                </span>
                <span>
                  {item.answered_count}/{item.total_questions} 题
                </span>
                <span>目标 {Number(item.target_score).toFixed(1)} 分</span>
                <span>
                  {item.average_band != null
                    ? `平均 ${Number(item.average_band).toFixed(1)} 分`
                    : "未评分"}
                </span>
                {item.mode === "assignment" && (
                  <span className="text-blue-600">口语作业</span>
                )}
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
