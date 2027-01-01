"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import SessionReview from "@/components/records/session-review";
import UserMenu from "@/components/user-menu";
import { apiFetch } from "@/lib/api-client";
import { RequireAuth } from "@/lib/auth-client";
import {
  DIRECTION_LABELS,
  type AssignmentRosterItem,
  type TeacherAssignmentDetail,
  type TeacherSubmissionDetail,
} from "@/lib/classes-types";

type FilterKey = "all" | "submitted" | "unsubmitted" | "graded";

function formatTime(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function statusOf(item: AssignmentRosterItem): "unsubmitted" | "submitted" | "graded" {
  if (!item.submitted) return "unsubmitted";
  return item.review_status === "graded" ? "graded" : "submitted";
}

function AssignmentSubmissions({ id }: { id: string }) {
  const [data, setData] = useState<TeacherAssignmentDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [subDetail, setSubDetail] = useState<TeacherSubmissionDetail | null>(
    null,
  );
  const [subLoading, setSubLoading] = useState(false);
  const [subError, setSubError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [reviewPending, setReviewPending] = useState(false);
  const [reviewMessage, setReviewMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  async function loadAssignment() {
    try {
      const res = await apiFetch(`/api/assignments/${id}`, {
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "加载作业失败");
      setData(json as TeacherAssignmentDetail);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载作业失败");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadAssignment();
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function openSubmission(submissionId: string) {
    setSelectedId(submissionId);
    setSubDetail(null);
    setSubError("");
    setReviewMessage(null);
    setSubLoading(true);
    try {
      const res = await apiFetch(`/api/submissions/${submissionId}`, {
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "加载提交详情失败");
      const detail = json as TeacherSubmissionDetail;
      setSubDetail(detail);
      setFeedback(detail.submission.teacher_feedback ?? "");
    } catch (err) {
      setSubError(err instanceof Error ? err.message : "加载提交详情失败");
    } finally {
      setSubLoading(false);
    }
  }

  async function handleReview(grade: boolean) {
    if (!selectedId || reviewPending) return;
    setReviewMessage(null);
    setReviewPending(true);
    try {
      const res = await apiFetch(`/api/submissions/${selectedId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ feedback, grade }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setReviewMessage({
          tone: "error",
          text: json.error ?? "保存失败，请稍后重试",
        });
        return;
      }
      setReviewMessage({
        tone: "success",
        text: grade ? "已标记为已批改" : "反馈已保存",
      });
      await loadAssignment();
      await openSubmission(selectedId);
    } catch {
      setReviewMessage({ tone: "error", text: "网络异常，保存失败" });
    } finally {
      setReviewPending(false);
    }
  }

  if (loading) return <p className="text-sm text-slate-500">正在加载…</p>;
  if (error || !data) {
    return (
      <div className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        <p>{error || "作业不存在"}</p>
        <Link href="/teacher/classes" className="text-blue-600 hover:underline">
          返回班级列表
        </Link>
      </div>
    );
  }

  const { assignment, roster, stats } = data;
  const filtered = roster.filter((item) => {
    if (filter === "all") return true;
    return statusOf(item) === filter;
  });

  const filterButtons: { key: FilterKey; label: string; count: number }[] = [
    { key: "all", label: "全部", count: stats.total_students },
    { key: "submitted", label: "已交", count: stats.submitted_count },
    { key: "unsubmitted", label: "未交", count: stats.unsubmitted_count },
    { key: "graded", label: "已批改", count: stats.graded_count },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <Link
          href={`/teacher/classes/detail/?id=${assignment.class_id}`}
          className="text-sm text-blue-600 hover:underline"
        >
          ← 返回班级
        </Link>
        <UserMenu />
      </div>

      <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold">{assignment.title}</h1>
            <p className="mt-0.5 text-xs text-slate-500">
              {assignment.class_name} ·{" "}
              {DIRECTION_LABELS[assignment.direction]} · 共{" "}
              {assignment.total_questions} 题
              {assignment.due_at
                ? ` · 截止 ${formatTime(assignment.due_at)}`
                : ""}
            </p>
          </div>
        </div>
        {assignment.description && (
          <p className="whitespace-pre-wrap text-sm text-slate-700">
            {assignment.description}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="text-xs text-slate-500">总人数</div>
            <div className="text-xl font-bold text-slate-900">
              {stats.total_students}
            </div>
          </div>
          <div className="rounded-lg border border-blue-200 bg-blue-50 p-3">
            <div className="text-xs text-blue-600">已交</div>
            <div className="text-xl font-bold text-blue-700">
              {stats.submitted_count}
            </div>
          </div>
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
            <div className="text-xs text-amber-700">未交</div>
            <div className="text-xl font-bold text-amber-800">
              {stats.unsubmitted_count}
            </div>
          </div>
          <div className="rounded-lg border border-green-200 bg-green-50 p-3">
            <div className="text-xs text-green-700">已批改</div>
            <div className="text-xl font-bold text-green-800">
              {stats.graded_count}
            </div>
          </div>
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap gap-2">
          {filterButtons.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setFilter(item.key)}
              className={`rounded border px-3 py-1.5 text-sm ${
                filter === item.key
                  ? "border-blue-500 bg-blue-50 text-blue-700"
                  : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {item.label}（{item.count}）
            </button>
          ))}
        </div>

        {filtered.length === 0 ? (
          <p className="text-sm text-slate-500">暂无学生</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {filtered.map((item) => {
              const status = statusOf(item);
              return (
                <li
                  key={item.student_id}
                  className={`flex flex-wrap items-center justify-between gap-2 py-2.5 ${
                    selectedId === item.submission_id ? "bg-blue-50/50" : ""
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-800">
                      {item.display_name}
                      {item.real_name && (
                        <span className="ml-2 text-xs text-slate-500">
                          {item.real_name}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500">
                      {status === "unsubmitted"
                        ? "未提交"
                        : `提交于 ${formatTime(item.submitted_at)}${
                            item.average_band != null
                              ? ` · 平均 ${Number(item.average_band).toFixed(1)} 分`
                              : ""
                          }`}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded border px-2 py-0.5 text-xs ${
                        status === "graded"
                          ? "border-green-200 bg-green-50 text-green-700"
                          : status === "submitted"
                            ? "border-blue-200 bg-blue-50 text-blue-700"
                            : "border-amber-200 bg-amber-50 text-amber-700"
                      }`}
                    >
                      {status === "graded"
                        ? "已批改"
                        : status === "submitted"
                          ? "已提交"
                          : "未交"}
                    </span>
                    {item.submitted && item.submission_id && (
                      <button
                        type="button"
                        onClick={() => void openSubmission(item.submission_id!)}
                        className="rounded border border-slate-300 bg-white px-3 py-1 text-sm text-slate-700 hover:bg-slate-50"
                      >
                        {selectedId === item.submission_id ? "查看中" : "查看"}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {selectedId && (
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
          {subLoading && <p className="text-sm text-slate-500">正在加载提交…</p>}
          {subError && (
            <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {subError}
            </p>
          )}
          {subDetail && (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">
                    {subDetail.student.display_name}
                    {subDetail.student.real_name
                      ? `（${subDetail.student.real_name}）`
                      : ""}
                  </h2>
                  <p className="text-xs text-slate-500">
                    提交于 {formatTime(subDetail.submission.submitted_at)} ·{" "}
                    {subDetail.submission.review_status === "graded"
                      ? "已批改"
                      : "待批改"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(null);
                    setSubDetail(null);
                  }}
                  className="text-sm text-slate-500 hover:underline"
                >
                  关闭
                </button>
              </div>

              {subDetail.session ? (
                <SessionReview
                  detail={subDetail.session}
                  title={subDetail.submission.assignment_title}
                  subtitle={`${subDetail.student.display_name} · 提交于 ${formatTime(
                    subDetail.submission.submitted_at,
                  )}`}
                />
              ) : (
                <p className="text-sm text-slate-500">暂无作答记录</p>
              )}

              <div className="space-y-2 border-t border-slate-200 pt-3">
                <label className="block text-sm font-medium text-slate-700">
                  老师评语
                </label>
                <textarea
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                  rows={3}
                  maxLength={3000}
                  placeholder="写给学生的反馈（选填）"
                  className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
                />
                {reviewMessage && (
                  <p
                    className={`rounded border px-3 py-2 text-sm ${
                      reviewMessage.tone === "success"
                        ? "border-green-200 bg-green-50 text-green-700"
                        : "border-red-200 bg-red-50 text-red-700"
                    }`}
                  >
                    {reviewMessage.text}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleReview(false)}
                    disabled={reviewPending}
                    className="rounded border border-slate-300 bg-white px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                  >
                    {reviewPending ? "保存中…" : "保存反馈"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleReview(true)}
                    disabled={reviewPending}
                    className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60"
                  >
                    {reviewPending ? "提交中…" : "保存并标记已批改"}
                  </button>
                </div>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}

function SubmissionsView() {
  const searchParams = useSearchParams();
  const id = searchParams.get("id") ?? "";
  if (!id) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">
        作业不存在
      </div>
    );
  }
  return <AssignmentSubmissions id={id} />;
}

export default function TeacherSubmissionsPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-900 sm:p-8">
      <RequireAuth roles={["teacher", "admin"]}>
        {() => (
          <div className="mx-auto max-w-3xl">
            <Suspense fallback={<p className="text-sm text-slate-500">正在加载…</p>}>
              <SubmissionsView />
            </Suspense>
          </div>
        )}
      </RequireAuth>
    </main>
  );
}
