"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import ScoreFeedbackPanel from "@/components/practice/score-feedback-panel";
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

export default function SessionReview({
  detail,
  title,
  subtitle,
  backHref,
  backLabel = "返回",
  teacherFeedback = null,
  headerExtra,
}: {
  detail: PracticeSessionDetail;
  title: string;
  subtitle?: string;
  backHref?: string;
  backLabel?: string;
  teacherFeedback?: string | null;
  headerExtra?: ReactNode;
}) {
  const { session, answers } = detail;
  const scored = answers.filter((answer) => answer.overall_band != null);
  const average =
    scored.length > 0
      ? scored.reduce((sum, answer) => sum + Number(answer.overall_band), 0) /
        scored.length
      : null;

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-bold text-slate-900">{title}</h1>
          {subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}
          <p className="text-xs text-slate-500">
            {session.mode === "assignment" ? "口语作业" : "自由练习"} · 共{" "}
            {answers.length} 题 · 目标分数{" "}
            {Number(session.target_score).toFixed(1)} 分
            {average != null
              ? ` · 平均 ${average.toFixed(1)} 分`
              : ""}
            {session.completed_at ? ` · ${formatTime(session.completed_at)}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {headerExtra}
          {backHref && (
            <Link
              href={backHref}
              className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
            >
              {backLabel}
            </Link>
          )}
        </div>
      </header>

      {teacherFeedback && (
        <section className="rounded-xl border border-blue-200 bg-blue-50 p-4">
          <h2 className="text-sm font-semibold text-blue-900">老师评语</h2>
          <p className="mt-1 whitespace-pre-wrap text-sm text-blue-900">
            {teacherFeedback}
          </p>
        </section>
      )}

      {answers.map((answer) => (
        <article
          key={answer.id}
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              第 {answer.position + 1} 题
              {answer.topic_title ? ` · ${answer.topic_title}` : ""}
            </span>
            <span>
              {answer.overall_band != null
                ? `综合 ${Number(answer.overall_band).toFixed(1)} 分`
                : answer.status === "skipped"
                  ? "已跳过"
                  : "未评分"}
            </span>
          </div>
          <p className="whitespace-pre-wrap text-sm font-medium leading-relaxed text-slate-900">
            {answer.prompt_snapshot}
          </p>
          {answer.audio_url && (
            <div className="space-y-1">
              <div className="text-xs text-slate-500">我的录音</div>
              <audio
                controls
                preload="none"
                src={answer.audio_url}
                className="h-9 w-full"
              />
            </div>
          )}
          <div className="whitespace-pre-wrap rounded bg-slate-50 p-3 text-sm text-slate-700">
            {answer.transcript_final?.trim() || "（未作答 / 未确认口语稿）"}
          </div>
          <ScoreFeedbackPanel
            targetScore={answer.target_score ?? session.target_score}
            score={answer.score}
            scoringStatus={answer.scoring_status}
            scoringError={answer.scoring_error}
          />
        </article>
      ))}
    </div>
  );
}
