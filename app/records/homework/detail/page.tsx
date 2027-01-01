"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import SessionReview from "@/components/records/session-review";
import UserMenu from "@/components/user-menu";
import { apiFetch } from "@/lib/api-client";
import { RequireAuth, useAuth } from "@/lib/auth-client";
import {
  DIRECTION_LABELS,
  type StudentHomeworkDetail,
} from "@/lib/classes-types";
import type { PracticeSessionDetail } from "@/lib/practice/types";

function formatTime(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const STATUS_LABELS: Record<StudentHomeworkDetail["status"], string> = {
  pending: "待完成",
  submitted: "已提交",
  graded: "已批改",
};

function HomeworkDetail({ id }: { id: string }) {
  const router = useRouter();
  const { user } = useAuth();
  const [homework, setHomework] = useState<StudentHomeworkDetail | null>(null);
  const [sessionDetail, setSessionDetail] =
    useState<PracticeSessionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState("");
  const [targetScore, setTargetScore] = useState(() =>
    typeof user?.target_score === "number" ? user.target_score : 6.5,
  );
  const [nowMs, setNowMs] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    apiFetch(`/api/homework/${id}`, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error ?? "作业不存在或无权访问");
        const hw = data.homework as StudentHomeworkDetail;
        if (active) setHomework(hw);
        if (hw.submission?.session_id) {
          const sessRes = await apiFetch(
            `/api/practice/sessions/${hw.submission.session_id}`,
            { cache: "no-store" },
          );
          const sessData = await sessRes.json().catch(() => ({}));
          if (active && sessRes.ok) {
            setSessionDetail(sessData as PracticeSessionDetail);
          }
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "加载作业失败");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setNowMs(Date.now());
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function handleStart() {
    if (!homework || starting) return;
    setStartError("");
    setStarting(true);
    try {
      const res = await apiFetch(`/api/assignments/${homework.id}/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target_score: targetScore }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.session_id) {
        setStartError(data.error ?? "无法开始作答，请稍后重试");
        return;
      }
      router.push(`/student/practice/session/?id=${data.session_id}`);
    } catch {
      setStartError("网络异常，无法开始作答，请稍后重试");
    } finally {
      setStarting(false);
    }
  }

  if (loading) return <p className="text-sm text-slate-500">正在加载…</p>;
  if (error) {
    return (
      <div className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        <p>{error}</p>
        <Link href="/records/homework" className="text-blue-600 hover:underline">
          返回我的作业记录
        </Link>
      </div>
    );
  }
  if (!homework) return null;

  const overdue = Boolean(
    nowMs !== null &&
      homework.due_at &&
      new Date(homework.due_at).getTime() < nowMs &&
      homework.status === "pending",
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <Link
          href="/records/homework"
          className="text-sm text-blue-600 hover:underline"
        >
          ← 返回作业记录
        </Link>
        <UserMenu />
      </div>

      <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold">{homework.title}</h1>
            <p className="mt-0.5 text-xs text-slate-500">
              {homework.class_name} · {DIRECTION_LABELS[homework.direction]} ·
              共 {homework.total_questions} 题
              {homework.due_at ? ` · 截止 ${formatTime(homework.due_at)}` : ""}
            </p>
          </div>
          <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-700">
            {STATUS_LABELS[homework.status]}
          </span>
        </div>
        {homework.description && (
          <p className="whitespace-pre-wrap text-sm text-slate-700">
            {homework.description}
          </p>
        )}
      </section>

      {homework.submission && sessionDetail && (
        <div className="space-y-2">
          <h2 className="text-base font-semibold text-slate-800">我的提交</h2>
          <SessionReview
            detail={sessionDetail}
            title={homework.title}
            subtitle={`${homework.class_name} · ${
              homework.status === "graded" ? "已批改" : "已提交"
            } · ${formatTime(homework.submission.submitted_at)}`}
            backHref="/records/homework"
            backLabel="返回作业记录"
            teacherFeedback={homework.submission.teacher_feedback}
          />
        </div>
      )}

      {homework.submission && !sessionDetail && (
        <p className="text-sm text-slate-500">提交记录加载失败，请刷新重试</p>
      )}

      {!homework.submission && (
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
          {homework.questions.length > 0 && (
            <div className="space-y-2">
              <h2 className="text-sm font-semibold text-slate-800">题目</h2>
              <ol className="space-y-2">
                {homework.questions.map((question, index) => (
                  <li
                    key={question.id}
                    className="rounded border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700"
                  >
                    <div className="text-xs text-slate-400">
                      第 {index + 1} 题
                      {question.topic_title ? ` · ${question.topic_title}` : ""}
                    </div>
                    {question.text}
                  </li>
                ))}
              </ol>
            </div>
          )}

          {overdue ? (
            <p className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
              作业已截止
            </p>
          ) : (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-slate-700">
                    本次目标分数
                  </span>
                  <span className="font-semibold text-blue-700">
                    {targetScore.toFixed(1)} 分
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={9}
                  step={0.5}
                  value={targetScore}
                  onChange={(e) => setTargetScore(Number(e.target.value))}
                  className="w-full accent-blue-600"
                  aria-label="本次目标分数"
                />
              </div>
              {startError && (
                <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {startError}
                </p>
              )}
              <button
                type="button"
                onClick={() => void handleStart()}
                disabled={starting}
                className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60 sm:w-auto"
              >
                {starting
                  ? "正在进入…"
                  : homework.draft_session_id
                    ? "继续作答"
                    : "开始作答"}
              </button>
            </>
          )}
        </section>
      )}
    </div>
  );
}

function DetailView() {
  const searchParams = useSearchParams();
  const id = searchParams.get("id") ?? "";
  if (!id) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">
        作业不存在
      </div>
    );
  }
  return <HomeworkDetail id={id} />;
}

export default function HomeworkDetailPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-900 sm:p-8">
      <RequireAuth roles={["student", "teacher", "admin"]}>
        {() => (
          <div className="mx-auto max-w-3xl">
            <Suspense fallback={<p className="text-sm text-slate-500">正在加载…</p>}>
              <DetailView />
            </Suspense>
          </div>
        )}
      </RequireAuth>
    </main>
  );
}
