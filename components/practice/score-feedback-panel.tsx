import type { SpeakingScore, TargetScore } from "@/lib/practice/types";

const CRITERIA: { key: keyof SpeakingScore["criteria"]; label: string }[] = [
  { key: "fluency_coherence", label: "流利度与连贯性" },
  { key: "lexical_resource", label: "词汇资源" },
  { key: "grammatical_range_accuracy", label: "语法多样性与准确性" },
  { key: "pronunciation", label: "发音" },
];

export default function ScoreFeedbackPanel({
  targetScore,
  score,
}: {
  targetScore: TargetScore;
  score: SpeakingScore | null;
}) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-800">评分反馈（模板占位）</h3>
        <span className="text-xs text-slate-400">
          AI 评分将在下一步接入，当前不生成真实分数
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {CRITERIA.map((criteria) => (
          <div
            key={criteria.key}
            className="rounded border border-slate-200 bg-slate-50 px-3 py-2"
          >
            <div className="text-[11px] text-slate-500">{criteria.label}</div>
            <div className="mt-1 text-lg font-semibold text-slate-700">
              {score?.criteria[criteria.key] ?? "—"}
            </div>
          </div>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded border border-slate-200 p-3">
          <div className="text-xs font-medium text-slate-600">优点</div>
          {score && score.strengths.length > 0 ? (
            <ul className="mt-1 list-disc pl-4 text-sm text-slate-600 space-y-1">
              {score.strengths.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-xs text-slate-400">
              完成录音、转写与评分后显示。
            </p>
          )}
        </div>
        <div className="rounded border border-slate-200 p-3">
          <div className="text-xs font-medium text-slate-600">不足与建议</div>
          {score && score.weaknesses.length > 0 ? (
            <ul className="mt-1 list-disc pl-4 text-sm text-slate-600 space-y-1">
              {score.weaknesses.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-xs text-slate-400">
              完成录音、转写与评分后显示。
            </p>
          )}
        </div>
      </div>

      <div className="rounded border border-dashed border-slate-300 bg-slate-50 p-3">
        <div className="text-xs font-medium text-slate-600">
          目标分数 {targetScore} 分 · 提升稿
        </div>
        {score?.improved_version ? (
          <p className="mt-1 text-sm text-slate-700 whitespace-pre-wrap">
            {score.improved_version}
          </p>
        ) : (
          <p className="mt-1 text-xs text-slate-400">
            按你的目标分数生成对应水平的高端修改/提升版，将在评分接口接入后显示。
          </p>
        )}
      </div>
    </section>
  );
}
