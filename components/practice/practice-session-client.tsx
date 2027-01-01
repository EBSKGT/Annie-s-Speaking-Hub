"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api-client";
import RecordingPanel from "./recording-panel";
import ScoreFeedbackPanel from "./score-feedback-panel";
import { releaseMicrophone } from "@/lib/practice/microphone";
import type {
  PracticeAnswerDetail,
  PracticeSessionDetail,
  PracticeSessionInfo,
} from "@/lib/practice/types";

type BusyAction =
  | ""
  | "upload"
  | "transcribe"
  | "save-transcript"
  | "confirm"
  | "unconfirm"
  | "score"
  | "skip"
  | "complete"
  | "exit";

type PlayState = "idle" | "playing" | "played" | "unsupported";

function initialIndexFor(detail: PracticeSessionDetail): number {
  const max = Math.max(0, detail.answers.length - 1);
  if (detail.session.status !== "in_progress") return 0;
  return Math.min(Math.max(0, detail.session.current_index), max);
}

export default function PracticeSessionClient({
  userName,
  initialDetail,
}: {
  userName: string;
  initialDetail: PracticeSessionDetail;
}) {
  const router = useRouter();
  const [session, setSession] = useState<PracticeSessionInfo>(
    initialDetail.session,
  );
  const [answers, setAnswers] = useState<PracticeAnswerDetail[]>(
    initialDetail.answers,
  );
  const [currentIndex, setCurrentIndex] = useState(() =>
    initialIndexFor(initialDetail),
  );
  const [transcriptDraft, setTranscriptDraft] = useState(() => {
    const index = initialIndexFor(initialDetail);
    return initialDetail.answers[index]?.transcript_final ?? "";
  });
  const [playState, setPlayState] = useState<PlayState>("idle");
  const [playMessage, setPlayMessage] = useState("");
  const [recordingActive, setRecordingActive] = useState(false);
  const [busy, setBusy] = useState<BusyAction>("");
  const [transcriptError, setTranscriptError] = useState("");
  const [actionError, setActionError] = useState("");
  const [showExitConfirm, setShowExitConfirm] = useState(false);

  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const recordingActiveRef = useRef(false);

  const currentAnswer =
    answers.find((answer) => answer.position === currentIndex) ??
    answers[currentIndex] ??
    null;
  const promptText = currentAnswer?.prompt_snapshot ?? "";

  function stopSpeech() {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    utteranceRef.current = null;
  }

  function playQuestion(text: string, auto: boolean) {
    if (!text) return;
    if (
      typeof window === "undefined" ||
      !("speechSynthesis" in window) ||
      typeof SpeechSynthesisUtterance === "undefined"
    ) {
      setPlayState("unsupported");
      setPlayMessage("当前浏览器不支持语音播放，请直接阅读题目作答。");
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-US";
    utterance.rate = 0.95;
    utteranceRef.current = utterance;
    setPlayState("playing");
    setPlayMessage("");
    utterance.onend = () => {
      if (utteranceRef.current !== utterance) return;
      utteranceRef.current = null;
      setPlayState("played");
    };
    utterance.onerror = (event) => {
      const code = (event as { error?: string }).error;
      if (code === "interrupted" || code === "canceled") return;
      if (utteranceRef.current !== utterance) return;
      utteranceRef.current = null;
      setPlayState("idle");
      setPlayMessage(
        auto
          ? "自动播放被浏览器拦截，请点击“播放问题”。"
          : "语音播放失败，请重试或直接作答。",
      );
    };
    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      utteranceRef.current = null;
      setPlayState("idle");
      setPlayMessage("语音播放失败，请重试或直接作答。");
    }
  }

  // 进入每道题自动播放一次（浏览器限制时降级为手动点击）
  useEffect(() => {
    if (session.status !== "in_progress") return;
    const timer = window.setTimeout(() => {
      if (recordingActiveRef.current) return;
      playQuestion(promptText, true);
    }, 350);
    return () => {
      window.clearTimeout(timer);
      stopSpeech();
    };
  }, [currentIndex, session.status, session.id, promptText]);


  // 离开页面：停止语音并释放麦克风（权限在本次练习内复用）
  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      releaseMicrophone();
    };
  }, []);

  function replaceAnswer(updated: PracticeAnswerDetail) {
    setAnswers((prev) =>
      prev.map((item) => (item.id === updated.id ? updated : item)),
    );
  }

  async function persistProgress(index: number) {
    try {
      await apiFetch(`/api/practice/sessions/${session.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "progress", current_index: index }),
      });
    } catch {
      // 进度保存失败不阻塞作答，下次操作会重试
    }
  }

  async function transcribeAnswer(answerId: string) {
    setBusy("transcribe");
    setTranscriptError("");
    try {
      const res = await apiFetch(
        `/api/practice/sessions/${session.id}/answers/${answerId}/transcribe`,
        { method: "POST" },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setTranscriptError(
          data.error ?? "语音转写失败，可手动填写口语稿后确认",
        );
        return;
      }
      const updated = data.answer as PracticeAnswerDetail;
      replaceAnswer(updated);
      setTranscriptDraft(updated.transcript_final ?? "");
    } catch {
      setTranscriptError("网络异常，语音转写失败，可手动填写口语稿后确认");
    } finally {
      setBusy("");
    }
  }

  async function handleSaveRecording(
    answerId: string,
    blob: Blob,
    mime: string,
    durationMs: number,
  ): Promise<string | null> {
    setBusy("upload");
    let uploadError: string | null = null;
    try {
      const size = blob.size;
      const base = `/api/practice/sessions/${session.id}/answers/${answerId}/audio`;
      const prepRes = await apiFetch(base, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "prepare",
          mime,
          size,
          duration_ms: durationMs,
        }),
      });
      const prepData = await prepRes.json().catch(() => ({}));
      if (!prepRes.ok || !prepData.upload_url) {
        uploadError = prepData.error ?? "准备上传录音失败，请重试";
      } else {
        const putRes = await fetch(prepData.upload_url as string, {
          method: "PUT",
          headers: {
            "content-type": mime,
            "x-upsert": "false",
          },
          body: blob,
        });
        if (!putRes.ok) {
          uploadError = `录音上传失败（HTTP ${putRes.status}），请重试`;
        } else {
          const confirmRes = await apiFetch(base, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "confirm",
              path: prepData.path,
              mime,
              duration_ms: durationMs,
              size,
            }),
          });
          const confirmData = await confirmRes.json().catch(() => ({}));
          if (!confirmRes.ok) {
            uploadError = confirmData.error ?? "保存录音失败，请重试";
          } else {
            const updated = confirmData.answer as PracticeAnswerDetail;
            replaceAnswer(updated);
            setTranscriptDraft("");
          }
        }
      }
    } catch {
      uploadError = "网络异常，录音上传失败，请重试";
    } finally {
      setBusy("");
    }
    if (uploadError) return uploadError;
    await transcribeAnswer(answerId);
    return null;
  }

  async function saveTranscriptInternal(
    confirm: boolean,
    answer: PracticeAnswerDetail | null,
    text: string,
  ): Promise<boolean> {
    if (!answer) return false;
    if (confirm && !text.trim()) {
      setTranscriptError("口语稿不能为空，请填写后再确认");
      return false;
    }
    setBusy(confirm ? "confirm" : "save-transcript");
    setTranscriptError("");
    try {
      const res = await apiFetch(
        `/api/practice/sessions/${session.id}/answers/${answer.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ transcript_final: text, confirm }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setTranscriptError(data.error ?? "保存口语稿失败，请稍后重试");
        return false;
      }
      const updated = data.answer as PracticeAnswerDetail;
      replaceAnswer(updated);
      setTranscriptDraft(updated.transcript_final ?? "");
      return true;
    } catch {
      setTranscriptError("网络异常，保存口语稿失败，请稍后重试");
      return false;
    } finally {
      setBusy("");
    }
  }

  async function flushTranscriptDraft(
    answer: PracticeAnswerDetail | null,
    text: string,
  ) {
    if (!answer || answer.transcript_confirmed || !answer.audio_path) return;
    const draft = text.trim();
    if (!draft || draft === (answer.transcript_final ?? "").trim()) return;
    await saveTranscriptInternal(false, answer, text);
  }

  async function handleUnconfirm() {
    const answer = currentAnswer;
    if (!answer || busy || !answer.audio_path) return;
    setBusy("unconfirm");
    setTranscriptError("");
    try {
      const res = await apiFetch(
        `/api/practice/sessions/${session.id}/answers/${answer.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            transcript_final: transcriptDraft,
            confirm: false,
          }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setTranscriptError(data.error ?? "操作失败，请稍后重试");
        return;
      }
      const updated = data.answer as PracticeAnswerDetail;
      replaceAnswer(updated);
      setTranscriptDraft(updated.transcript_final ?? "");
    } catch {
      setTranscriptError("网络异常，操作失败，请稍后重试");
    } finally {
      setBusy("");
    }
  }

  async function handleScore() {
    const answer = currentAnswer;
    if (!answer || busy) return;
    if (!answer.transcript_confirmed) {
      setTranscriptError("请先确认口语稿后再进行 AI 评分");
      return;
    }
    setBusy("score");
    setTranscriptError("");
    try {
      const res = await apiFetch(
        `/api/practice/sessions/${session.id}/answers/${answer.id}/score`,
        { method: "POST" },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        replaceAnswer({
          ...answer,
          scoring_status: "failed",
          scoring_error: data.error ?? "AI 评分失败，请稍后重试",
        });
        return;
      }
      replaceAnswer(data.answer as PracticeAnswerDetail);
    } catch {
      replaceAnswer({
        ...answer,
        scoring_status: "failed",
        scoring_error: "网络异常，AI 评分失败，请稍后重试",
      });
    } finally {
      setBusy("");
    }
  }

  async function handleComplete() {
    if (busy) return;
    setActionError("");
    await flushTranscriptDraft(currentAnswer, transcriptDraft);
    setBusy("complete");
    try {
      const res = await apiFetch(`/api/practice/sessions/${session.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "complete" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(data.error ?? "完成练习失败，请重试");
        return;
      }
      stopSpeech();
      setSession((prev) => ({
        ...prev,
        status: "completed",
        completed_at: new Date().toISOString(),
      }));
    } catch {
      setActionError("网络异常，完成练习失败，请重试");
    } finally {
      setBusy("");
    }
  }

  function moveToQuestion(next: number) {
    const nextAnswer =
      answers.find((answer) => answer.position === next) ?? answers[next];
    stopSpeech();
    setCurrentIndex(next);
    setTranscriptDraft(nextAnswer?.transcript_final ?? "");
    setTranscriptError("");
    setActionError("");
    setPlayState("idle");
    setPlayMessage("");
    void persistProgress(next);
  }

  async function handleNext() {
    if (busy) return;
    const index = currentIndex;
    if (index >= answers.length - 1) {
      await handleComplete();
      return;
    }
    await flushTranscriptDraft(currentAnswer, transcriptDraft);
    moveToQuestion(index + 1);
  }

  async function handleSkip() {
    if (busy) return;
    const answer = currentAnswer;
    if (!answer) return;
    const index = currentIndex;
    setActionError("");
    await flushTranscriptDraft(answer, transcriptDraft);
    setBusy("skip");
    try {
      const res = await apiFetch(
        `/api/practice/sessions/${session.id}/answers/${answer.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "skip" }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.answer) {
        replaceAnswer(data.answer as PracticeAnswerDetail);
      }
    } catch {
      // 跳过记录保存失败也允许继续，后续可由草稿恢复
    } finally {
      setBusy("");
    }
    if (index >= answers.length - 1) {
      await handleComplete();
    } else {
      moveToQuestion(index + 1);
    }
  }

  async function handleExit() {
    stopSpeech();
    await flushTranscriptDraft(currentAnswer, transcriptDraft);
    setBusy("exit");
    try {
      await apiFetch(`/api/practice/sessions/${session.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "progress",
          current_index: currentIndex,
        }),
      });
    } catch {
      // 退出时进度保存失败也不阻塞返回，已有草稿仍保留
    }
    router.push("/student/practice");
  }

  function handleRecordingChange(recording: boolean) {
    recordingActiveRef.current = recording;
    setRecordingActive(recording);
  }

  // ============================================================
  // 已完成：只读复盘
  // ============================================================
  if (session.status === "completed") {
    const scored = answers.filter((answer) => answer.overall_band != null);
    const average =
      scored.length > 0
        ? scored.reduce((sum, answer) => sum + Number(answer.overall_band), 0) /
          scored.length
        : null;
    return (
      <div className="space-y-4">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900">练习已完成</h1>
            <p className="mt-1 text-sm text-slate-500">
              {userName} · 共 {answers.length} 题 · 目标分数{" "}
              {session.target_score.toFixed(1)} 分
              {average != null
                ? ` · 已评分 ${scored.length} 题 · 三项均分（不含发音）${average.toFixed(1)} 分`
                : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={() => router.push("/student/practice")}
            className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
          >
            返回练习首页
          </button>
        </header>
        <p className="rounded-lg border border-green-200 bg-green-50 px-4 py-2 text-sm text-green-800">
          本次练习的录音、口语稿与评分已保存到你的练习记录中。
        </p>

        {answers.map((answer) => (
          <article
            key={answer.id}
            className="space-y-2 rounded-xl border border-slate-200 bg-white p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span>
                第 {answer.position + 1} 题 · {answer.topic_title || "P1"}
              </span>
              <span>
                {answer.overall_band != null
                  ? `综合 ${Number(answer.overall_band).toFixed(1)} 分（不含发音）`
                  : answer.status === "skipped"
                    ? "已跳过"
                    : "未评分"}
              </span>
            </div>
            <p className="whitespace-pre-wrap text-sm font-medium text-slate-900">
              {answer.prompt_snapshot}
            </p>
            <div className="whitespace-pre-wrap rounded bg-slate-50 p-3 text-sm text-slate-700">
              {answer.transcript_final?.trim() || "（未作答 / 未确认口语稿）"}
            </div>
            {answer.score?.improved_version && (
              <div className="whitespace-pre-wrap rounded border border-dashed border-slate-300 p-3 text-sm text-slate-700">
                <div className="mb-1 text-xs font-medium text-slate-500">
                  目标分数{" "}
                  {Number(
                    answer.score.target_score ??
                      answer.target_score ??
                      session.target_score,
                  ).toFixed(1)}{" "}
                  分 · 提升稿
                </div>
                {answer.score.improved_version}
              </div>
            )}
          </article>
        ))}
      </div>
    );
  }

  if (!currentAnswer) {
    return (
      <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-6 text-center">
        <p className="text-sm text-slate-600">本次练习没有可作答的题目</p>
        <button
          type="button"
          onClick={() => router.push("/student/practice")}
          className="text-sm text-blue-600 hover:underline"
        >
          返回练习首页
        </button>
      </div>
    );
  }

  const navDisabled = recordingActive || busy !== "";
  const playDisabled =
    playState === "playing" || playState === "unsupported" || navDisabled;
  const scoreButtonLabel =
    busy === "score"
      ? "AI 评分中…"
      : currentAnswer.score
        ? "重新评分"
        : "生成 AI 评分与提升稿";

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">
            P1 口语练习
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            {userName} · 目标分数 {session.target_score.toFixed(1)} 分 ·
            退出会保存草稿
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowExitConfirm(true)}
          className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
        >
          退出练习
        </button>
      </header>

      {showExitConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="退出练习确认"
        >
          <div className="w-full max-w-sm space-y-3 rounded-xl bg-white p-5 shadow-lg">
            <h2 className="text-base font-semibold text-slate-900">
              确认退出本次练习？
            </h2>
            <p className="text-sm text-slate-600">
              退出后当前进度会保存为草稿，可在练习首页点击“继续练习”接着作答；
              本次练习尚未正式完成。
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowExitConfirm(false)}
                disabled={busy === "exit"}
                className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                继续练习
              </button>
              <button
                type="button"
                onClick={() => void handleExit()}
                disabled={busy === "exit"}
                className="rounded bg-slate-900 px-3 py-1.5 text-sm text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {busy === "exit" ? "保存草稿中…" : "保存草稿并退出"}
              </button>
            </div>
          </div>
        </div>
      )}

      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            第 {currentIndex + 1} 题 / 共 {answers.length} 题
          </span>
          <span>目标分数 {session.target_score.toFixed(1)} 分</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded bg-slate-100">
          <div
            className="h-full rounded bg-blue-600"
            style={{
              width: `${((currentIndex + 1) / Math.max(1, answers.length)) * 100}%`,
            }}
          />
        </div>
        <span className="inline-block rounded bg-blue-50 px-2 py-0.5 text-xs text-blue-700">
          {currentAnswer.topic_title || "P1"}
        </span>
        <h2 className="whitespace-pre-wrap text-base font-semibold leading-relaxed text-slate-900 sm:text-lg">
          {currentAnswer.prompt_snapshot}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => playQuestion(promptText, false)}
            disabled={playDisabled}
            className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {playState === "playing"
              ? "播放中…"
              : playState === "played"
                ? "重播问题"
                : "播放问题"}
          </button>
        </div>
        {playState === "playing" && (
          <p className="text-xs text-blue-600">
            问题播放中，播放结束后再开始录音作答…
          </p>
        )}
        {playMessage && <p className="text-xs text-slate-500">{playMessage}</p>}
      </section>

      <RecordingPanel
        key={currentAnswer.id}
        existingDurationMs={currentAnswer.audio_duration_ms}
        audioUrl={currentAnswer.audio_url}
        uploading={busy === "upload"}
        transcribing={busy === "transcribe"}
        disabled={playState === "playing" || navDisabled}
        onSave={(blob, mime, durationMs) =>
          handleSaveRecording(currentAnswer.id, blob, mime, durationMs)
        }
        onRecordingChange={handleRecordingChange}
      />

      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-800">
            口语稿（语音转写）
          </h3>
          {currentAnswer.transcript_confirmed && (
            <span className="rounded bg-green-50 px-2 py-0.5 text-xs text-green-700">
              已确认
            </span>
          )}
        </div>

        {!currentAnswer.audio_path ? (
          <p className="rounded border border-dashed border-slate-300 bg-slate-50 p-3 text-sm text-slate-400">
            请先完成录音并上传，系统会自动转写口语稿；转写失败时也可以手动填写。
          </p>
        ) : (
          <>
            {busy === "transcribe" && (
              <p className="text-sm text-blue-700">正在转写口语稿，请稍候…</p>
            )}
            {transcriptError && (
              <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {transcriptError}
              </p>
            )}
            <textarea
              value={transcriptDraft}
              onChange={(event) => setTranscriptDraft(event.target.value)}
              disabled={
                currentAnswer.transcript_confirmed ||
                busy === "transcribe" ||
                busy === "score"
              }
              rows={4}
              placeholder="转写稿会显示在这里，可检查、修改后确认"
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm leading-relaxed disabled:bg-slate-50 disabled:text-slate-600"
            />
            <div className="flex flex-wrap items-center gap-2">
              {!currentAnswer.transcript_confirmed ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      void saveTranscriptInternal(
                        true,
                        currentAnswer,
                        transcriptDraft,
                      )
                    }
                    disabled={navDisabled || !transcriptDraft.trim().length}
                    className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busy === "confirm" ? "确认中…" : "确认口语稿"}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void saveTranscriptInternal(
                        false,
                        currentAnswer,
                        transcriptDraft,
                      )
                    }
                    disabled={navDisabled}
                    className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busy === "save-transcript" ? "保存中…" : "保存草稿"}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleUnconfirm()}
                  disabled={navDisabled}
                  className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy === "unconfirm" ? "处理中…" : "修改口语稿"}
                </button>
              )}
              <button
                type="button"
                onClick={() => void transcribeAnswer(currentAnswer.id)}
                disabled={navDisabled}
                className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy === "transcribe" ? "转写中…" : "重新转写"}
              </button>
            </div>
          </>
        )}
      </section>

      <ScoreFeedbackPanel
        targetScore={currentAnswer.target_score ?? session.target_score}
        score={currentAnswer.score}
        scoringStatus={currentAnswer.scoring_status}
        scoringError={currentAnswer.scoring_error}
      />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void handleScore()}
          disabled={
            !currentAnswer.transcript_confirmed ||
            navDisabled ||
            !currentAnswer.audio_path
          }
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {scoreButtonLabel}
        </button>
        {!currentAnswer.transcript_confirmed && (
          <span className="text-xs text-slate-400">
            确认口语稿后可生成评分与提升稿
          </span>
        )}
      </div>

      {actionError && (
        <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {actionError}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
        <button
          type="button"
          onClick={() => void handleSkip()}
          disabled={navDisabled}
          className="text-sm text-slate-500 hover:underline disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy === "skip" ? "跳过中…" : "跳过本题"}
        </button>
        <button
          type="button"
          onClick={() => void handleNext()}
          disabled={navDisabled}
          className="rounded-lg bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy === "complete"
            ? "正在完成…"
            : currentIndex >= answers.length - 1
              ? "完成练习"
              : "下一题"}
        </button>
      </div>
    </div>
  );
}
