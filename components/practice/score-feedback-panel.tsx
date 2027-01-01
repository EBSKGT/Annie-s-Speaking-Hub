import type {
  PracticeScoringStatus,
  SpeakingScore,
} from "@/lib/practice/types";

const CRITERIA: { key: keyof SpeakingScore["criteria"]; label: string }[] = [
  { key: "fluency_coherence", label: "流利度与连贯性" },
  { key: "lexical_resource", label: "词汇资源" },
  { key: "grammatical_range_accuracy", label: "语法多样性与准确性" },
  { key: "pronunciation", label: "发音" },
];

export default function ScoreFeedbackPanel({
  targetScore,
  score,
  scoringStatus = "pending",
  scoringError = null,
}: {
  targetScore: number;
  score: SpeakingScore | null;
  scoringStatus?: PracticeScoringStatus;
  scoringError?: string | null;
}) {
  const effectiveTarget = score?.target_score ?? targetScore;
  const processing = scoringStatus === "processing";

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-800">AI 评分与反馈</h3>
        <span className="text-xs text-slate-400">
          当前为文本评测：发音待接入音频评测
        </span>
      </div>

      {scoringError && (
        <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {scoringError}
        </p>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {CRITERIA.map((criteria) => {
          const value = score?.criteria[criteria.key];
          return (
            <div
              key={criteria.key}
              className="rounded border border-slate-200 bg-slate-50 px-3 py-2"
            >
              <div className="text-[11px] text-slate-500">{criteria.label}</div>
              {criteria.key === "pronunciation" ? (
                <div className="mt-1 text-xs font-medium text-slate-400">
                  待接入音频评测
                </div>
              ) : (
                <div className="mt-1 text-lg font-semibold text-slate-700">
                  {processing ? "…" : (value ?? "—")}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
        <div className="text-xs text-slate-500">
          综合评分（由流利度、词汇、语法三项推导，不含发音）
        </div>
        <div className="mt-1 text-lg font-semibold text-blue-700">
          {processing ? "评分中…" : score?.overall != null ? `${score.overall.toFixed(1)} 分` : "—"}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded border border-slate-200 p-3">
          <div className="text-xs font-medium text-slate-600">优点</div>
          {score && score.strengths.length > 0 ? (
            <ul className="mt-1 list-disc space-y-1 pl-4 text-sm text-slate-600">
              {score.strengths.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-xs text-slate-400">
              确认口语稿并完成 AI 评分后显示。
            </p>
          )}
        </div>
        <div className="rounded border border-slate-200 p-3">
          <div className="text-xs font-medium text-slate-600">不足与建议</div>
          {score && score.weaknesses.length > 0 ? (
            <ul className="mt-1 list-disc space-y-1 pl-4 text-sm text-slate-600">
              {score.weaknesses.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-xs text-slate-400">
              确认口语稿并完成 AI 评分后显示。
            </p>
          )}
        </div>
      </div>

      <div className="rounded border border-dashed border-slate-300 bg-slate-50 p-3">
        <div className="text-xs font-medium text-slate-600">
          目标分数 {Number(effectiveTarget).toFixed(1)} 分 · 提升稿
        </div>
        {score?.improved_version ? (
          <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">
            {score.improved_version}
          </p>
        ) : (
          <p className="mt-1 text-xs text-slate-400">
            按本次目标分数生成高分修改/提升版，评分完成后显示。
          </p>
        )}
      </div>
    </section>
  );
}
