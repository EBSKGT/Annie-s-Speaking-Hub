"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import RecordingPanel from "./recording-panel";
import ScoreFeedbackPanel from "./score-feedback-panel";
import {
  availableQuestionCount,
  buildPracticeQueue,
  clampTotalQuestions,
} from "@/lib/practice/selection";
import {
  DEFAULT_TARGET_SCORE,
  TARGET_SCORES,
  isValidTargetScore,
  type PracticeAnswerDraft,
  type PracticeDraft,
  type PracticeQueueItem,
  type PracticeTopicsResponse,
  type TargetScore,
} from "@/lib/practice/types";

const DRAFT_KEY = "annie:practice:p1:draft:v1";

type Phase = "setup" | "practice" | "summary";

function isValidPracticeDraft(value: unknown): value is PracticeDraft {
  if (!value || typeof value !== "object") return false;
  const draft = value as Partial<PracticeDraft>;
  if (draft.version !== 1 || draft.part !== 1) return false;
  if (typeof draft.savedAt !== "string") return false;
  if (
    typeof draft.targetScore !== "number" ||
    !TARGET_SCORES.includes(draft.targetScore as TargetScore)
  ) {
    return false;
  }
  if (!Array.isArray(draft.queue) || draft.queue.length === 0) return false;
  const queueOk = draft.queue.every(
    (item) =>
      item &&
      typeof item.questionId === "string" &&
      typeof item.questionText === "string" &&
      typeof item.topicId === "string" &&
      typeof item.topicTitle === "string",
  );
  if (!queueOk) return false;
  if (typeof draft.currentIndex !== "number") return false;
  if (
    !Number.isInteger(draft.currentIndex) ||
    draft.currentIndex < 0 ||
    draft.currentIndex >= draft.queue.length
  ) {
    return false;
  }
  if (!Array.isArray(draft.answers) || draft.answers.length !== draft.queue.length) {
    return false;
  }
  return draft.answers.every(
    (answer) =>
      answer &&
      (answer.status === "pending" ||
        answer.status === "recorded_placeholder" ||
        answer.status === "skipped") &&
      typeof answer.elapsedMs === "number",
  );
}

function formatSavedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

export default function PracticeClient({
  userName,
  defaultTargetScore,
}: {
  userName: string;
  defaultTargetScore?: number;
}) {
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
  const [targetScore, setTargetScore] =
    useState<TargetScore>(accountTargetScore);
  const [setupError, setSetupError] = useState("");
  const [draftPrompt, setDraftPrompt] = useState<PracticeDraft | null>(null);

  const [phase, setPhase] = useState<Phase>("setup");
  const [queue, setQueue] = useState<PracticeQueueItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<PracticeAnswerDraft[]>([]);

  const [speechState, setSpeechState] = useState<
    "idle" | "speaking" | "finished"
  >("idle");
  const [speechMessage, setSpeechMessage] = useState("");

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [savedSessionId, setSavedSessionId] = useState<string | null>(null);

  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const draftRef = useRef<PracticeDraft | null>(null);

  const allTopics = useMemo(
    () => (topicsData ? topicsData.groups.flatMap((group) => group.topics) : []),
    [topicsData],
  );
  const selectedAvailable = useMemo(
    () => availableQuestionCount(allTopics, selectedTopicIds),
    [allTopics, selectedTopicIds],
  );
  const currentQuestion = queue[currentIndex] ?? null;

  // 加载 P1 当季新题 + 上季老题
  useEffect(() => {
    let active = true;
    fetch("/api/practice/topics?part=1", { cache: "no-store" })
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

  // 读取 localStorage 草稿
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const raw = window.localStorage.getItem(DRAFT_KEY);
        if (!raw) return;
        const parsed: unknown = JSON.parse(raw);
        if (isValidPracticeDraft(parsed)) {
          setDraftPrompt(parsed);
        } else {
          window.localStorage.removeItem(DRAFT_KEY);
        }
      } catch {
        try {
          window.localStorage.removeItem(DRAFT_KEY);
        } catch {
          // ignore
        }
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  // 练习中每次状态变化自动保存草稿（只在本地，不写数据库）
  useEffect(() => {
    if (phase !== "practice" || queue.length === 0) return;
    const draft: PracticeDraft = {
      version: 1,
      part: 1,
      savedAt: new Date().toISOString(),
      targetScore,
      queue,
      currentIndex,
      answers,
    };
    draftRef.current = draft;
    try {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // localStorage 不可用时忽略
    }
  }, [phase, queue, currentIndex, answers, targetScore]);

  // 退出/切后台时再刷一次草稿
  useEffect(() => {
    const flushDraft = () => {
      const draft = draftRef.current;
      if (!draft) return;
      try {
        window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      } catch {
        // ignore
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flushDraft();
    };
    window.addEventListener("pagehide", flushDraft);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flushDraft);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  // 离开页面时停止语音播放
  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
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

  function stopSpeech() {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    utteranceRef.current = null;
  }

  function speakQuestion() {
    const current = queue[currentIndex];
    if (!current) return;
    if (
      typeof window === "undefined" ||
      !("speechSynthesis" in window) ||
      typeof SpeechSynthesisUtterance === "undefined"
    ) {
      setSpeechState("idle");
      setSpeechMessage("当前浏览器不支持语音播放，请直接开始作答。");
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(current.questionText);
    utterance.lang = "en-US";
    utterance.rate = 0.95;
    utteranceRef.current = utterance;
    utterance.onstart = () => {
      setSpeechState("speaking");
      setSpeechMessage("");
    };
    utterance.onend = () => {
      setSpeechState("finished");
      setSpeechMessage("播放结束，可以开始作答。");
    };
    utterance.onerror = (event) => {
      const errorCode = (event as { error?: string }).error;
      if (errorCode === "interrupted" || errorCode === "canceled") return;
      setSpeechState("idle");
      setSpeechMessage("语音播放失败，请重试或直接作答。");
    };
    window.speechSynthesis.speak(utterance);
  }

  function handleStart() {
    if (!topicsData) return;
    if (selectedTopicIds.length === 0) {
      setSetupError("请先选择至少一个主题");
      return;
    }
    if (selectedAvailable <= 0) {
      setSetupError("所选主题暂时没有可用题目");
      return;
    }
    const count = clampTotalQuestions(totalQuestions, selectedAvailable);
    const nextQueue = buildPracticeQueue(
      allTopics,
      selectedTopicIds,
      count,
    );
    if (nextQueue.length === 0) {
      setSetupError("没有抽到可用题目，请调整主题或题数");
      return;
    }
    const effectiveScore = useDefaultScore
      ? accountTargetScore
      : tempTargetScore;
    stopSpeech();
    setSetupError("");
    setTargetScore(effectiveScore);
    setQueue(nextQueue);
    setAnswers(
      nextQueue.map(() => ({ status: "pending", elapsedMs: 0 })),
    );
    setCurrentIndex(0);
    setSpeechState("idle");
    setSpeechMessage("");
    setSaveError("");
    setSavedSessionId(null);
    setDraftPrompt(null);
    setPhase("practice");
  }

  function handleResumeDraft() {
    if (!draftPrompt) return;
    stopSpeech();
    setQueue(draftPrompt.queue);
    setAnswers(draftPrompt.answers);
    setCurrentIndex(draftPrompt.currentIndex);
    setTargetScore(draftPrompt.targetScore);
    setSpeechState("idle");
    setSpeechMessage("");
    setSaveError("");
    setSavedSessionId(null);
    setSetupError("");
    setDraftPrompt(null);
    setPhase("practice");
  }

  function handleDiscardDraft() {
    try {
      window.localStorage.removeItem(DRAFT_KEY);
    } catch {
      // ignore
    }
    draftRef.current = null;
    setDraftPrompt(null);
  }

  function handleRecordStop(elapsedMs: number) {
    setAnswers((prev) =>
      prev.map((answer, index) =>
        index === currentIndex
          ? { ...answer, status: "recorded_placeholder", elapsedMs }
          : answer,
      ),
    );
  }

  function goNext(skipped: boolean) {
    if (queue.length === 0) return;
    const index = currentIndex;
    stopSpeech();
    const nextAnswers = answers.map((answer, i) => {
      if (i !== index) return answer;
      if (skipped) return { ...answer, status: "skipped" as const };
      return answer;
    });
    setAnswers(nextAnswers);
    setSpeechState("idle");
    setSpeechMessage("");
    if (index >= queue.length - 1) {
      void finishSession(nextAnswers);
    } else {
      setCurrentIndex(index + 1);
    }
  }

  async function finishSession(finalAnswers: PracticeAnswerDraft[]) {
    if (queue.length === 0) return;
    stopSpeech();
    setPhase("summary");
    setSpeechState("idle");
    setSpeechMessage("");

    const draft: PracticeDraft = {
      version: 1,
      part: 1,
      savedAt: new Date().toISOString(),
      targetScore,
      queue,
      currentIndex: Math.min(currentIndex, queue.length - 1),
      answers: finalAnswers,
    };
    draftRef.current = draft;
    try {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // ignore
    }
    await submitSession(finalAnswers);
  }

  async function submitSession(finalAnswers: PracticeAnswerDraft[]) {
    setSaving(true);
    setSaveError("");
    setSavedSessionId(null);
    try {
      const res = await fetch("/api/practice/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          part: 1,
          target_score: targetScore,
          items: queue.map((question, index) => ({
            question_id: question.questionId,
            status:
              finalAnswers[index]?.status === "skipped" ? "skipped" : "pending",
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSaveError(data.error ?? "保存失败，草稿已保留，请重试");
        return;
      }
      setSavedSessionId(data.session_id ?? "saved");
      setDraftPrompt(null);
      draftRef.current = null;
      try {
        window.localStorage.removeItem(DRAFT_KEY);
      } catch {
        // ignore
      }
    } catch {
      setSaveError("网络异常，保存失败，草稿已保留，可稍后重试");
    } finally {
      setSaving(false);
    }
  }

  function backToSetup() {
    stopSpeech();
    try {
      window.localStorage.removeItem(DRAFT_KEY);
    } catch {
      // ignore
    }
    draftRef.current = null;
    setPhase("setup");
    setQueue([]);
    setAnswers([]);
    setCurrentIndex(0);
    setUseDefaultScore(true);
    setTempTargetScore(accountTargetScore);
    setTargetScore(accountTargetScore);
    setSaveError("");
    setSavedSessionId(null);
    setDraftPrompt(null);
    setSpeechState("idle");
    setSpeechMessage("");
    setSetupError("");
  }

  const answeredPlaceholderCount = answers.filter(
    (answer) => answer.status === "recorded_placeholder",
  ).length;
  const skippedCount = answers.filter(
    (answer) => answer.status === "skipped",
  ).length;

  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">口语练习</h1>
        <p className="text-sm text-slate-500">
          学生端 · {userName} · 当前仅开放 P1 练习模板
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
          className="rounded-lg border border-slate-200 bg-slate-100 px-4 py-2 text-sm text-slate-400 cursor-not-allowed"
        >
          P2 <span className="ml-1 text-[10px]">敬请期待</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected="false"
          disabled
          title="P3 敬请期待，当前仅开放 P1"
          className="rounded-lg border border-slate-200 bg-slate-100 px-4 py-2 text-sm text-slate-400 cursor-not-allowed"
        >
          P3 <span className="ml-1 text-[10px]">敬请期待</span>
        </button>
      </div>

      {phase === "setup" && (
        <div className="space-y-4">
          {draftPrompt && (
            <div className="flex flex-col gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-medium text-amber-900">
                  检测到未完成的 P1 练习草稿
                </p>
                <p className="mt-0.5 text-xs text-amber-700">
                  共 {draftPrompt.queue.length} 题，进行到第{" "}
                  {draftPrompt.currentIndex + 1} 题 · 保存于{" "}
                  {formatSavedAt(draftPrompt.savedAt)}
                </p>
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
                  onClick={handleDiscardDraft}
                  className="rounded border border-amber-300 bg-white px-3 py-1.5 text-sm text-amber-800 hover:bg-amber-100"
                >
                  放弃草稿
                </button>
              </div>
            </div>
          )}

          {loadingTopics && (
            <div className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-500">
              正在加载 P1 题目…
            </div>
          )}

          {!loadingTopics && loadError && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 space-y-2">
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
            <div className="rounded-lg border border-slate-200 bg-white p-6 text-center space-y-2">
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
                {topicsData.previous_season.quarter} · 仅展示当季新题 + 上季老题，历史题不展示
              </div>

              {setupError && (
                <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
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
                      已选 {selectedTopicIds.length} 个主题，共有 {selectedAvailable}{" "}
                      道可用题目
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
                    分
                  </div>

                  <button
                    type="button"
                    onClick={handleStart}
                    className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 sm:w-auto"
                  >
                    开始本次练习
                  </button>
                </section>
              )}
            </>
          )}
        </div>
      )}

      {phase === "practice" && currentQuestion && (
        <div className="space-y-4">
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>
                第 {currentIndex + 1} 题 / 共 {queue.length} 题
              </span>
              <span>目标分数 {targetScore} 分</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded bg-slate-100">
              <div
                className="h-full rounded bg-blue-600"
                style={{
                  width: `${((currentIndex + 1) / queue.length) * 100}%`,
                }}
              />
            </div>
            <span className="inline-block rounded bg-blue-50 px-2 py-0.5 text-xs text-blue-700">
              {currentQuestion.topicTitle}
            </span>
          </div>

          <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
            <h2 className="text-base font-semibold leading-relaxed text-slate-900 sm:text-lg">
              {currentQuestion.questionText}
            </h2>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={speakQuestion}
                disabled={speechState === "speaking"}
                className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {speechState === "speaking" ? "播放中…" : "播放问题"}
              </button>
              <button
                type="button"
                onClick={speakQuestion}
                disabled={speechState === "speaking"}
                className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                重播问题
              </button>
              <button
                type="button"
                onClick={() => goNext(true)}
                className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50"
              >
                跳过本题
              </button>
            </div>
            {speechMessage && (
              <p className="text-xs text-slate-500">{speechMessage}</p>
            )}
            {speechState === "speaking" && (
              <p className="text-xs text-blue-600">
                问题播放中，请播放结束后开始作答…
              </p>
            )}
          </section>

          <RecordingPanel
            key={`${currentQuestion.questionId}-${currentIndex}`}
            disabled={speechState === "speaking"}
            onStop={handleRecordStop}
          />

          <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-800">
                口语稿展示区
              </h3>
              <span className="text-xs text-slate-400">
                转写与修改确认将在下一步接入
              </span>
            </div>
            <div className="min-h-[84px] rounded border border-dashed border-slate-300 bg-slate-50 p-3 text-sm text-slate-400">
              转写稿将在这里显示，学生可修改并确认后用于评分。
            </div>
          </section>

          <ScoreFeedbackPanel targetScore={targetScore} score={null} />

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => goNext(false)}
              className="rounded-lg bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              {currentIndex === queue.length - 1 ? "完成练习" : "下一题"}
            </button>
          </div>
        </div>
      )}

      {phase === "summary" && (
        <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="text-xl font-semibold text-slate-900">
            练习已完成
          </h2>
          <p className="text-sm text-slate-600">
            共 {queue.length} 题 · 录音占位完成 {answeredPlaceholderCount} 题 ·
            跳过 {skippedCount} 题 · 目标分数 {targetScore} 分
          </p>

          {saving && (
            <p className="text-sm text-blue-700">正在保存正式记录…</p>
          )}

          {saveError && !saving && (
            <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {saveError}
            </div>
          )}

          {savedSessionId && (
            <div className="rounded border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
              已保存正式记录
              {savedSessionId !== "saved"
                ? `（场次 ${savedSessionId.slice(0, 8)}…）`
                : ""}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {!saving && !savedSessionId && (
              <button
                type="button"
                onClick={() => void submitSession(answers)}
                className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700"
              >
                重试保存
              </button>
            )}
            {!saving && (
              <button
                type="button"
                onClick={backToSetup}
                className="rounded border border-slate-300 bg-white px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
              >
                {savedSessionId ? "再练一场" : "返回主题选择"}
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
