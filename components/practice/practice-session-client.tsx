"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import SessionReview from "@/components/records/session-review";
import { BackLink, ForwardLink } from "@/components/nav-link";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { convertAudioBlobToWav } from "@/lib/audio/wav";
import { InlineLoading, Spinner } from "@/components/loading-state";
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

type ConfigStatus = {
  stt: { configured: boolean; missing: string[] };
  ai: { configured: boolean; missing: string[] };
};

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
  const [configStatus, setConfigStatus] = useState<ConfigStatus | null>(null);
  const [configStatusError, setConfigStatusError] = useState("");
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

  useEffect(() => {
    let active = true;
    apiFetch("/api/practice/config-status", { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (!active) return;
        if (!res.ok) {
          setConfigStatusError(
            data?.error ??
              `获取转写/评分配置状态失败（HTTP ${res.status}）`,
          );
          return;
        }
        if (data?.stt && data?.ai) {
          setConfigStatus(data as ConfigStatus);
          setConfigStatusError("");
        }
      })
      .catch((err) => {
        if (active) {
          setConfigStatusError(
            errorMessage(err, "获取转写/评分配置状态失败"),
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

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
      setPlayMessage("当前浏览器不支持语音播放，请更换浏览器后重试。");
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
          ? "自动播放被浏览器拦截，请点击“播放题目”。"
          : "语音播放失败，请重试。",
      );
    };
    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      utteranceRef.current = null;
      setPlayState("idle");
      setPlayMessage("语音播放失败，请重试。");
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
    } catch (err) {
      setTranscriptError(
        errorMessage(err, "语音转写失败，可手动填写口语稿后确认"),
      );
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
      // 浏览器默认录音多为 WebM/Opus 或 MP4，先统一转为火山引擎一句话识别支持的 16kHz 单声道 WAV
      let uploadBlob = blob;
      let uploadMime = mime;
      try {
        uploadBlob = await convertAudioBlobToWav(blob);
        uploadMime = "audio/wav";
      } catch (convertErr) {
        console.warn("[practice] 录音转换为 WAV 失败，将尝试上传原始录音", convertErr);
      }
      const size = uploadBlob.size;
      const base = `/api/practice/sessions/${session.id}/answers/${answerId}/audio`;
      const prepRes = await apiFetch(base, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "prepare",
          mime: uploadMime,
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
            "content-type": uploadMime,
            "x-upsert": "false",
          },
          body: uploadBlob,
        });
        if (!putRes.ok) {
          const putText = await putRes.text().catch(() => "");
          uploadError = `录音上传失败（HTTP ${putRes.status}${
            putText.trim() ? `：${putText.trim().slice(0, 160)}` : ""
          }），请重新录音或稍后重试`;
        } else {
          const confirmRes = await apiFetch(base, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "confirm",
              path: prepData.path,
              mime: uploadMime,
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
    } catch (err) {
      uploadError = errorMessage(err, "录音上传失败，请重试");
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
    } catch (err) {
      setTranscriptError(errorMessage(err, "保存口语稿失败，请稍后重试"));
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
    } catch (err) {
      setTranscriptError(errorMessage(err, "操作失败，请稍后重试"));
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
    } catch (err) {
      replaceAnswer({
        ...answer,
        scoring_status: "failed",
        scoring_error: errorMessage(err, "AI 评分失败，请稍后重试"),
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
        setActionError(data.error ?? "保存记录失败，请重试");
        return;
      }
      stopSpeech();
      setSession((prev) => ({
        ...prev,
        status: "completed",
        completed_at: new Date().toISOString(),
      }));
    } catch (err) {
      setActionError(errorMessage(err, "保存记录失败，请重试"));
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
    if (session.mode === "assignment") {
      router.push("/records/homework/");
    } else {
      router.push("/student/practice/");
    }
  }

  function handleRecordingChange(recording: boolean) {
    recordingActiveRef.current = recording;
    setRecordingActive(recording);
  }

  const isAssignment = session.mode === "assignment";

  // ============================================================
  // 已完成：复盘（可展示题目、口语稿、评分）
  // ============================================================
  if (session.status === "completed") {
    return (
      <SessionReview
        detail={{ session, answers }}
        title={isAssignment ? "作业已提交" : "练习已完成"}
        subtitle={isAssignment ? session.assignment_title ?? undefined : userName}
        backHref={
          isAssignment && session.assignment_id
            ? `/records/homework/detail/?id=${session.assignment_id}`
            : "/student/practice/"
        }
        backLabel={isAssignment ? "查看作业记录" : "返回练习首页"}
        headerExtra={
          <ForwardLink
            href={isAssignment ? "/records/homework/" : "/records/practice/"}
            label={isAssignment ? "我的作业记录" : "我的做题记录"}
          />
        }
      />
    );
  }

  if (!currentAnswer) {
    return (
      <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-6 text-center">
        <p className="text-sm text-slate-600">暂无可作答的题目</p>
        <div className="flex justify-center">
          <BackLink
            href={isAssignment ? "/records/homework/" : "/student/practice/"}
            label="返回"
          />
        </div>
      </div>
    );
  }

  const navDisabled = recordingActive || busy !== "";
  const playDisabled =
    playState === "playing" || playState === "unsupported" || navDisabled;
  const scoreButtonLabel = currentAnswer.score
    ? "重新评分"
    : "生成 AI 评分与提升稿";

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">
            {isAssignment ? "口语作业" : "口语练习"}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            {userName} · 目标分数 {session.target_score.toFixed(1)} 分
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowExitConfirm(true)}
          className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
        >
          退出
        </button>
      </header>

      {configStatusError && (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {configStatusError}
        </p>
      )}

      {configStatus &&
        (!configStatus.stt.configured || !configStatus.ai.configured) && (
          <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {!configStatus.stt.configured && (
              <p>
                语音转写暂未配置（缺少 {configStatus.stt.missing.join("、")}
                ），录音后可在下方手动填写口语稿。
              </p>
            )}
            {!configStatus.ai.configured && (
              <p>
                AI 评分暂未配置（缺少 {configStatus.ai.missing.join("、")}
                ），配置后即可评分。
              </p>
            )}
          </div>
        )}

      {showExitConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="退出确认"
        >
          <div className="w-full max-w-sm space-y-3 rounded-xl bg-white p-5 shadow-lg">
            <h2 className="text-base font-semibold text-slate-900">
              确定退出吗？
            </h2>
            <p className="text-sm text-slate-600">
              当前进度会保存为草稿，可稍后继续。
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowExitConfirm(false)}
                disabled={busy === "exit"}
                className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                继续作答
              </button>
              <button
                type="button"
                onClick={() => void handleExit()}
                disabled={busy === "exit"}
                className="rounded bg-slate-900 px-3 py-1.5 text-sm text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {busy === "exit" ? (
                  <InlineLoading label="正在保存…" />
                ) : (
                  "保存草稿并退出"
                )}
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
        {currentAnswer.topic_title && (
          <span className="inline-block rounded bg-blue-50 px-2 py-0.5 text-xs text-blue-700">
            {currentAnswer.topic_title}
          </span>
        )}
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
                ? "重播题目"
                : "播放题目"}
          </button>
        </div>
        {playState === "playing" && (
          <p className="text-xs text-blue-600">题目播放中…</p>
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
          <h3 className="text-sm font-semibold text-slate-800">口语稿</h3>
          {currentAnswer.transcript_confirmed && (
            <span className="rounded bg-green-50 px-2 py-0.5 text-xs text-green-700">
              已确认
            </span>
          )}
        </div>

        {!currentAnswer.audio_path ? (
          <p className="rounded border border-dashed border-slate-300 bg-slate-50 p-3 text-sm text-slate-400">
            完成录音后自动转写，也可手动填写。
          </p>
        ) : (
          <>
            {busy === "transcribe" && (
              <p className="loading-fade inline-flex items-center gap-2 text-sm text-blue-700">
                <Spinner size="sm" />
                正在转写口语稿，请稍候…
              </p>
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
              placeholder="口语稿会显示在这里，可检查、修改后确认"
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
                    {busy === "confirm" ? (
                      <InlineLoading label="正在确认…" />
                    ) : (
                      "确认口语稿"
                    )}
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
                    {busy === "save-transcript" ? (
                      <span className="inline-flex items-center gap-1.5">
                        <Spinner size="sm" />
                        正在保存…
                      </span>
                    ) : (
                      "保存草稿"
                    )}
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
                {busy === "transcribe" ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Spinner size="sm" />
                    正在转写…
                  </span>
                ) : (
                  "重新转写"
                )}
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
          {busy === "score" ? (
            <InlineLoading label="正在评分…" />
          ) : (
            scoreButtonLabel
          )}
        </button>
        {!currentAnswer.transcript_confirmed && (
          <span className="text-xs text-slate-400">
            确认口语稿后可评分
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
          {busy === "complete" ? (
            <InlineLoading label="正在提交…" />
          ) : currentIndex >= answers.length - 1 ? (
            isAssignment ? (
              "提交作业"
            ) : (
              "完成练习"
            )
          ) : (
            "下一题"
          )}
        </button>
      </div>
    </div>
  );
}
