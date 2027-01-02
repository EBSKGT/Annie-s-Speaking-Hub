"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { InlineLoading, LoadingState } from "@/components/loading-state";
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

type TopicsCacheEntry = {
  data: PracticeTopicsResponse;
  expiresAt: number;
};

const topicsCache = new Map<number, TopicsCacheEntry>();
const TOPICS_CACHE_TTL_MS = 30_000;

export default function PracticeClient({
  defaultTargetScore,
  initialPart = 1,
}: {
  defaultTargetScore?: number;
  initialPart?: 1 | 2;
}) {
  const router = useRouter();
  const [part, setPart] = useState<1 | 2>(initialPart === 2 ? 2 : 1);
  const [accountTargetScore, setAccountTargetScore] = useState<TargetScore>(
    isValidTargetScore(defaultTargetScore)
      ? defaultTargetScore
      : DEFAULT_TARGET_SCORE,
  );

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

  // 每次都读取最新账号目标分数，避免使用旧缓存
  useEffect(() => {
    let active = true;
    apiFetch("/api/settings/profile", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) return;
        const data = await res.json().catch(() => ({}));
        const score = data?.profile?.target_score;
        if (active && isValidTargetScore(score)) {
          setAccountTargetScore(score);
          setTempTargetScore((prev) => (prev === DEFAULT_TARGET_SCORE ? score : prev));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // 加载当季新题 + 上季老题：part=1 为 P1，part=2 为 P2+P3 合并题库
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      if (!active) return;
      const cached = reloadKey === 0 ? topicsCache.get(part) : undefined;
      if (cached && cached.expiresAt > Date.now()) {
        setTopicsData(cached.data);
        setLoadError("");
        setLoadingTopics(false);
        return;
      }
      setLoadingTopics(true);
      setLoadError("");
      apiFetch(`/api/practice/topics?part=${part}`, { cache: "no-store" })
        .then(async (res) => {
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data.error ?? "加载题目失败");
          }
          if (active) {
            const response = data as PracticeTopicsResponse;
            topicsCache.set(part, {
              data: response,
              expiresAt: Date.now() + TOPICS_CACHE_TTL_MS,
            });
            setTopicsData(response);
            setLoadError("");
          }
        })
        .catch((err) => {
          if (active) {
            setLoadError(
              err instanceof Error ? err.message : "加载题目失败，请稍后重试",
            );
          }
        })
        .finally(() => {
          if (active) setLoadingTopics(false);
        });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [part, reloadKey]);

  // 加载数据库中的未完成练习草稿（in_progress）
  useEffect(() => {
    let active = true;
    apiFetch(`/api/practice/sessions?part=${part}`, { cache: "no-store" })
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
  }, [part]);

  function switchPart(next: 1 | 2) {
    if (next === part) return;
    setPart(next);
    setSelectedTopicIds([]);
    setTotalQuestions(0);
    setTopicsData(null);
    setLoadError("");
    setSetupError("");
    setDraft(null);
    setDraftError("");
    setLoadingTopics(true);
  }

  function retryLoadTopics() {
    topicsCache.delete(part);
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
    } catch (err) {
      setDraftError(errorMessage(err, "放弃草稿失败，请稍后重试"));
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
      setSetupError("所选主题暂无可用题目");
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
          part: part === 2 ? 2 : 1,
          target_score: effectiveScore,
          items: nextQueue.map((item) => ({ question_id: item.questionId })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.session_id) {
        setSetupError(data.error ?? "创建练习失败，请稍后重试");
        return;
      }
      router.push(`/student/practice/session/?id=${data.session_id}`);
    } catch (err) {
      setSetupError(errorMessage(err, "创建练习失败，请稍后重试"));
    } finally {
      setStarting(false);
    }
  }

  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">口语练习</h1>
      </header>

      <div className="flex items-center gap-2" role="tablist" aria-label="练习题型">
        <button
          type="button"
          role="tab"
          aria-selected={part === 1}
          onClick={() => switchPart(1)}
          disabled={starting}
          className={`rounded-lg px-4 py-2 text-sm font-medium transition disabled:opacity-60 ${
            part === 1
              ? "bg-blue-600 text-white"
              : "border border-slate-200 bg-white text-slate-600 hover:border-blue-300"
          }`}
        >
          P1
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={part === 2}
          onClick={() => switchPart(2)}
          disabled={starting}
          className={`rounded-lg px-4 py-2 text-sm font-medium transition disabled:opacity-60 ${
            part === 2
              ? "bg-blue-600 text-white"
              : "border border-slate-200 bg-white text-slate-600 hover:border-blue-300"
          }`}
        >
          P2+P3
        </button>
      </div>

      {draft && (
        <div className="flex flex-col gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-amber-900">未完成的练习</p>
            <p className="mt-0.5 text-xs text-amber-700">
              共 {draft.total_questions} 题 · 已作答 {draft.answered_count} 题 ·
              目标分数 {Number(draft.target_score).toFixed(1)} 分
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
              继续
            </button>
            <button
              type="button"
              onClick={() => void handleDiscardDraft()}
              disabled={discardingDraft}
              className="rounded border border-amber-300 bg-white px-3 py-1.5 text-sm text-amber-800 hover:bg-amber-100 disabled:opacity-60"
            >
              {discardingDraft ? "放弃中…" : "放弃"}
            </button>
          </div>
        </div>
      )}

      <div className="space-y-4">
        {loadingTopics && (
          <LoadingState
            label={part === 2 ? "正在加载 P2+P3 题目…" : "正在加载 P1 题目…"}
          />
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
          <div className="rounded-lg border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
            {part === 2 ? "P2+P3 合并练习暂无可用题目" : "暂无可用题目"}
          </div>
        )}

        {!loadingTopics && !loadError && topicsData && allTopics.length > 0 && (
          <>
            {setupError && (
              <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600">
                {setupError}
              </p>
            )}

            <section className="space-y-3">
              <h2 className="text-base font-semibold text-slate-800">
                选择主题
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
                    <p className="text-xs text-slate-400">暂无</p>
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
                                {topic.questions.length} 道题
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
                请先选择主题
              </p>
            ) : selectedAvailable <= 0 ? (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                所选主题暂无可用题目
              </p>
            ) : (
              <section className="space-y-5 rounded-lg border border-slate-200 bg-white p-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-800">
                    开始前确认
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    已选 {selectedTopicIds.length} 个主题 · {selectedAvailable}{" "}
                    道可用题目
                  </p>
                </div>

                <div className="space-y-2">
                  <span className="text-sm font-medium text-slate-700">
                    本次回答题数
                  </span>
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
                      默认（{accountTargetScore.toFixed(1)} 分）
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
                      临时调整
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
                      <p className="text-xs text-slate-500">仅本次生效</p>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => void handleStart()}
                  disabled={starting}
                  className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60 sm:w-auto"
                >
                  {starting ? (
                    <InlineLoading label="正在创建练习…" />
                  ) : (
                    "开始练习"
                  )}
                </button>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
