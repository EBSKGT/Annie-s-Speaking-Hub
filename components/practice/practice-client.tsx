"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api-client";
import {
  availableQuestionCount,
  buildPracticeQueue,
  clampTotalQuestions,
} from "@/lib/practice/selection";
import {
  DEFAULT_TARGET_SCORE,
  isValidTargetScore,
  type PracticeDraftSummary,
  type PracticeTopicsResponse,
  type TargetScore,
} from "@/lib/practice/types";

export default function PracticeClient({
  userName,
  defaultTargetScore,
}: {
  userName: string;
  defaultTargetScore?: number;
}) {
  const router = useRouter();
  const accountTargetScore: TargetScore = isValidTargetScore(defaultTargetScore)
    ? defaultTargetScore
    : DEFAULT_TARGET_SCORE;

  const [topicsData, setTopicsData] = useState<PracticeTopicsResponse | null>(
    null,
  );
  const [loadingTopics, setLoadingTopics] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const [selectedTopicIds, setSelectedTopicIds] = useState<string[]>([]);
  const [totalQuestions, setTotalQuestions] = useState(0);
  const [useDefaultScore, setUseDefaultScore] = useState(true);
  const [tempTargetScore, setTempTargetScore] =
    useState<TargetScore>(accountTargetScore);
  const [setupError, setSetupError] = useState("");
  const [starting, setStarting] = useState(false);

  const [draft, setDraft] = useState<PracticeDraftSummary | null>(null);
  const [draftError, setDraftError] = useState("");
  const [discardingDraft, setDiscardingDraft] = useState(false);

  const allTopics = useMemo(
    () => (topicsData ? topicsData.groups.flatMap((group) => group.topics) : []),
    [topicsData],
  );
  const selectedAvailable = useMemo(
    () => availableQuestionCount(allTopics, selectedTopicIds),
    [allTopics, selectedTopicIds],
  );

  // 加载 P1 当季新题 + 上季老题
  useEffect(() => {
    let active = true;
    apiFetch("/api/practice/topics?part=1", { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error ?? "加载练习题目失败");
        }
        if (active) {
          setTopicsData(data as PracticeTopicsResponse);
          setLoadError("");
        }
      })
      .catch((err) => {
        if (active) {
          setLoadError(
            err instanceof Error ? err.message : "加载练习题目失败，请稍后重试",
          );
        }
      })
      .finally(() => {
        if (active) setLoadingTopics(false);
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  // 加载数据库中的未完成练习草稿（in_progress）
  useEffect(() => {
    let active = true;
    apiFetch("/api/practice/sessions", { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return;
        if (active) {
          setDraft((data.draft as PracticeDraftSummary | null) ?? null);
        }
      })
      .catch(() => {
        // 草稿加载失败不影响开始新练习
      });
    return () => {
      active = false;
    };
  }, []);

  function retryLoadTopics() {
    setLoadError("");
    setLoadingTopics(true);
    setReloadKey((value) => value + 1);
  }

  function toggleTopic(topicId: string) {
    const next = selectedTopicIds.includes(topicId)
      ? selectedTopicIds.filter((id) => id !== topicId)
      : [...selectedTopicIds, topicId];
    setSelectedTopicIds(next);
    const available = availableQuestionCount(allTopics, next);
    if (available <= 0) {
      setTotalQuestions(0);
    } else {
      setTotalQuestions((prev) => {
        const base = prev > 0 ? prev : Math.min(5, available);
        return clampTotalQuestions(base, available);
      });
    }
    setSetupError("");
  }

  function changeTotalQuestions(delta: number) {
    if (selectedAvailable <= 0) return;
    setTotalQuestions((prev) =>
      clampTotalQuestions((prev || 1) + delta, selectedAvailable),
    );
  }

  function handleResumeDraft() {
    if (!draft) return;
    router.push(`/student/practice/session/?id=${draft.id}`);
  }

  async function handleDiscardDraft() {
    if (!draft || discardingDraft) return;
    setDraftError("");
    setDiscardingDraft(true);
    try {
      const res = await apiFetch(`/api/practice/sessions/${draft.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "abandon" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDraftError(data.error ?? "放弃草稿失败，请稍后重试");
        return;
      }
      setDraft(null);
    } catch {
      setDraftError("网络异常，放弃草稿失败，请稍后重试");
    } finally {
      setDiscardingDraft(false);
    }
  }

  async function handleStart() {
    if (!topicsData || starting) return;
    if (selectedTopicIds.length === 0) {
      setSetupError("请先选择至少一个主题");
      return;
    }
    if (selectedAvailable <= 0) {
      setSetupError("所选主题暂时没有可用题目");
      return;
    }
    const count = clampTotalQuestions(totalQuestions, selectedAvailable);
    const nextQueue = buildPracticeQueue(allTopics, selectedTopicIds, count);
    if (nextQueue.length === 0) {
      setSetupError("没有抽到可用题目，请调整主题或题数");
      return;
    }
    const effectiveScore = useDefaultScore
      ? accountTargetScore
      : tempTargetScore;

    setStarting(true);
    setSetupError("");
    try {
      const res = await apiFetch("/api/practice/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          part: 1,
          target_score: effectiveScore,
          items: nextQueue.map((item) => ({ question_id: item.questionId })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.session_id) {
        setSetupError(data.error ?? "创建练习失败，请稍后重试");
        return;
      }
      // 进入独立的全屏专注做题页面
      router.push(`/student/practice/session/?id=${data.session_id}`);
    } catch {
      setSetupError("网络异常，创建练习失败，请稍后重试");
    } finally {
      setStarting(false);
    }
  }

  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">口语练习</h1>
        <p className="text-sm text-slate-500">
          学生端 · {userName} · 当前仅开放 P1 练习
        </p>
      </header>

      <div className="flex items-center gap-2" role="tablist" aria-label="题型入口">
        <button
          type="button"
          role="tab"
          aria-selected="true"
          className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white"
        >
          P1
        </button>
        <button
          type="button"
          role="tab"
          aria-selected="false"
          disabled
          title="P2 敬请期待，当前仅开放 P1"
          className="cursor-not-allowed rounded-lg border border-slate-200 bg-slate-100 px-4 py-2 text-sm text-slate-400"
        >
          P2 <span className="ml-1 text-[10px]">敬请期待</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected="false"
          disabled
          title="P3 敬请期待，当前仅开放 P1"
          className="cursor-not-allowed rounded-lg border border-slate-200 bg-slate-100 px-4 py-2 text-sm text-slate-400"
        >
          P3 <span className="ml-1 text-[10px]">敬请期待</span>
        </button>
      </div>

      {draft && (
        <div className="flex flex-col gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-amber-900">
              检测到未完成的 P1 练习草稿
            </p>
            <p className="mt-0.5 text-xs text-amber-700">
              共 {draft.total_questions} 题，进行到第 {draft.current_index + 1}{" "}
              题 · 已作答 {draft.answered_count} 题 · 目标分数{" "}
              {Number(draft.target_score).toFixed(1)} 分
            </p>
            {draftError && (
              <p className="mt-1 text-xs text-red-600">{draftError}</p>
            )}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleResumeDraft}
              className="rounded bg-amber-600 px-3 py-1.5 text-sm text-white hover:bg-amber-700"
            >
              继续练习
            </button>
            <button
              type="button"
              onClick={() => void handleDiscardDraft()}
              disabled={discardingDraft}
              className="rounded border border-amber-300 bg-white px-3 py-1.5 text-sm text-amber-800 hover:bg-amber-100 disabled:opacity-60"
            >
              {discardingDraft ? "放弃中…" : "放弃草稿"}
            </button>
          </div>
        </div>
      )}

      <div className="space-y-4">
        {loadingTopics && (
          <div className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-500">
            正在加载 P1 题目…
          </div>
        )}

        {!loadingTopics && loadError && (
          <div className="space-y-2 rounded-lg border border-red-200 bg-red-50 p-4">
            <p className="text-sm text-red-700">{loadError}</p>
            <button
              type="button"
              onClick={retryLoadTopics}
              className="rounded border border-red-300 bg-white px-3 py-1.5 text-sm text-red-700 hover:bg-red-100"
            >
              重新加载
            </button>
          </div>
        )}

        {!loadingTopics && !loadError && topicsData && allTopics.length === 0 && (
          <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-6 text-center">
            <p className="text-base font-medium text-slate-700">
              当前还没有可练习的 P1 题目
            </p>
            <p className="text-sm text-slate-500">
              请联系老师上传题目材料并等待解析完成后，再来这里练习。
            </p>
          </div>
        )}

        {!loadingTopics && !loadError && topicsData && allTopics.length > 0 && (
          <>
            <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs text-slate-500">
              当前季度：{topicsData.current_season.year} Q
              {topicsData.current_season.quarter} · 上季：
              {topicsData.previous_season.year} Q
              {topicsData.previous_season.quarter} ·
              仅展示当季新题 + 上季老题，历史题不展示
            </div>

            {setupError && (
              <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600">
                {setupError}
              </p>
            )}

            <section className="space-y-3">
              <h2 className="text-base font-semibold text-slate-800">
                选择练习主题（可多选）
              </h2>
              {topicsData.groups.map((group) => (
                <div key={group.key} className="space-y-2">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-medium text-slate-700">
                      {group.label}
                    </h3>
                    <span className="text-xs text-slate-400">
                      {group.topics.length} 个主题
                    </span>
                  </div>
                  {group.topics.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      暂无{group.label}
                    </p>
                  ) : (
                    <div className="grid gap-2 sm:grid-cols-2">
                      {group.topics.map((topic) => {
                        const checked = selectedTopicIds.includes(topic.id);
                        return (
                          <label
                            key={topic.id}
                            className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition ${
                              checked
                                ? "border-blue-500 bg-blue-50"
                                : "border-slate-200 bg-white hover:border-slate-300"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleTopic(topic.id)}
                              className="mt-1 accent-blue-600"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-medium text-slate-800">
                                {topic.title}
                              </div>
                              <div className="mt-1 text-xs text-slate-500">
                                {topic.questions.length} 道题 · {topic.year} Q
                                {topic.quarter}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </section>

            {selectedTopicIds.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-3 text-sm text-slate-500">
                请先在上方选择至少一个主题，然后在开始前确认本次题数与本次目标分数。
              </p>
            ) : selectedAvailable <= 0 ? (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                所选主题暂时没有可用题目，请调整所选主题。
              </p>
            ) : (
              <section className="space-y-5 rounded-lg border border-slate-200 bg-white p-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-800">
                    开始前确认
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    已选 {selectedTopicIds.length} 个主题，共有{" "}
                    {selectedAvailable} 道可用题目
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-700">
                      本次回答题数
                    </span>
                    <span className="text-xs text-slate-400">
                      可选范围：1 – {selectedAvailable}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => changeTotalQuestions(-1)}
                      disabled={totalQuestions <= 1}
                      className="h-9 w-9 rounded border border-slate-300 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                    >
                      −
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={selectedAvailable}
                      value={totalQuestions}
                      onChange={(event) => {
                        const raw = Number(event.target.value);
                        setTotalQuestions(
                          clampTotalQuestions(
                            Number.isFinite(raw) ? raw : 1,
                            selectedAvailable,
                          ),
                        );
                      }}
                      className="h-9 w-20 rounded border border-slate-300 px-2 text-center text-sm"
                      aria-label="本次回答题数"
                    />
                    <button
                      type="button"
                      onClick={() => changeTotalQuestions(1)}
                      disabled={totalQuestions >= selectedAvailable}
                      className="h-9 w-9 rounded border border-slate-300 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                    >
                      +
                    </button>
                    <span className="text-xs text-slate-500">
                      共 {totalQuestions} 题
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-sm font-medium text-slate-700">
                    本次目标分数
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setUseDefaultScore(true)}
                      className={`rounded border px-3 py-1.5 text-sm ${
                        useDefaultScore
                          ? "border-blue-500 bg-blue-50 text-blue-700"
                          : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      使用账号默认（{accountTargetScore.toFixed(1)} 分）
                    </button>
                    <button
                      type="button"
                      onClick={() => setUseDefaultScore(false)}
                      className={`rounded border px-3 py-1.5 text-sm ${
                        !useDefaultScore
                          ? "border-blue-500 bg-blue-50 text-blue-700"
                          : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      临时调整本次目标分数
                    </button>
                  </div>
                  {!useDefaultScore && (
                    <div className="space-y-2 rounded border border-slate-200 bg-slate-50 p-3">
                      <div className="flex items-center gap-3">
                        <input
                          type="range"
                          min={0}
                          max={9}
                          step={0.5}
                          value={tempTargetScore}
                          onChange={(e) =>
                            setTempTargetScore(
                              Number(e.target.value) as TargetScore,
                            )
                          }
                          className="flex-1 accent-blue-600"
                          aria-label="本次临时目标分数"
                        />
                        <span className="w-16 text-right text-base font-semibold text-blue-700">
                          {tempTargetScore.toFixed(1)} 分
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">
                        本次练习将按 {tempTargetScore.toFixed(1)}{" "}
                        分保存，不会修改账号默认目标分数。
                      </p>
                    </div>
                  )}
                </div>

                <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  本次将练习 {totalQuestions} 题 · 目标分数{" "}
                  {(useDefaultScore
                    ? accountTargetScore
                    : tempTargetScore
                  ).toFixed(1)}{" "}
                  分 · 进入后将打开独立的专注做题页面
                </div>

                <button
                  type="button"
                  onClick={() => void handleStart()}
                  disabled={starting}
                  className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60 sm:w-auto"
                >
                  {starting ? "正在创建练习…" : "开始本次练习"}
                </button>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
