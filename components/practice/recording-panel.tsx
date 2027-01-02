"use client";

import { useEffect, useRef, useState } from "react";
import { acquireMicrophone, MicrophoneError } from "@/lib/practice/microphone";
import { Spinner } from "@/components/loading-state";

function formatSeconds(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

type RecorderPhase = "idle" | "requesting" | "recording";

const PREFERRED_MIME_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
];

export default function RecordingPanel({
  existingDurationMs,
  audioUrl,
  uploading = false,
  transcribing = false,
  disabled = false,
  onSave,
  onRecordingChange,
}: {
  existingDurationMs: number | null;
  audioUrl: string | null;
  uploading?: boolean;
  transcribing?: boolean;
  disabled?: boolean;
  onSave: (
    blob: Blob,
    mime: string,
    durationMs: number,
  ) => Promise<string | null>;
  onRecordingChange?: (recording: boolean) => void;
}) {
  const [phase, setPhase] = useState<RecorderPhase>("idle");
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState("");

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  const mountedRef = useRef(true);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearTimer();
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.onstop = null;
        recorder.ondataavailable = null;
        recorder.onerror = null;
        try {
          recorder.stop();
        } catch {
          // ignore
        }
      }
      recorderRef.current = null;
      onRecordingChange?.(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function startRecording() {
    if (disabled || uploading || transcribing || phase === "recording") return;
    setError("");
    setElapsedMs(0);
    setPhase("requesting");

    let stream: MediaStream;
    try {
      stream = await acquireMicrophone();
    } catch (err) {
      if (!mountedRef.current) return;
      setPhase("idle");
      setError(
        err instanceof MicrophoneError
          ? err.message
          : "无法打开麦克风，请检查权限后重试",
      );
      return;
    }
    if (!mountedRef.current) return;

    if (typeof MediaRecorder === "undefined") {
      setPhase("idle");
      setError("当前浏览器不支持录音，请使用最新版 Chrome / Edge / Safari");
      return;
    }

    let options: MediaRecorderOptions | undefined;
    if (typeof MediaRecorder.isTypeSupported === "function") {
      const supported = PREFERRED_MIME_TYPES.find((type) =>
        MediaRecorder.isTypeSupported(type),
      );
      if (supported) options = { mimeType: supported };
    }

    let recorder: MediaRecorder;
    try {
      recorder = options
        ? new MediaRecorder(stream, options)
        : new MediaRecorder(stream);
    } catch {
      setPhase("idle");
      setError("无法开始录音，请刷新页面或更换浏览器后重试");
      return;
    }

    chunksRef.current = [];
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        chunksRef.current.push(event.data);
      }
    };
    recorder.onerror = () => {
      clearTimer();
      if (!mountedRef.current) return;
      setPhase("idle");
      onRecordingChange?.(false);
      setError("录音过程中出现错误，请重新录音");
    };
    recorder.onstop = () => {
      clearTimer();
      onRecordingChange?.(false);
      const chunks = chunksRef.current;
      chunksRef.current = [];
      const durationMs = Math.max(1, Date.now() - startedAtRef.current);
      const rawMime =
        recorder.mimeType || chunks[0]?.type || "audio/webm";
      const blob = new Blob(chunks, { type: rawMime });
      if (!mountedRef.current) return;
      setPhase("idle");
      if (!blob.size) {
        setError("未录制到有效音频，请重新录音");
        return;
      }
      const mime = rawMime.split(";")[0].trim().toLowerCase() || "audio/webm";
      setElapsedMs(durationMs);
      void onSave(blob, mime, durationMs).then((saveError) => {
        if (!mountedRef.current) return;
        if (saveError) setError(saveError);
      });
    };

    recorderRef.current = recorder;
    startedAtRef.current = Date.now();
    recorder.start();
    setPhase("recording");
    onRecordingChange?.(true);
    clearTimer();
    timerRef.current = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAtRef.current);
    }, 200);
  }

  function stopRecording() {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    recorder.stop();
  }

  const busy = uploading || transcribing;
  const hasRecording = Boolean(audioUrl) || existingDurationMs !== null;
  const displayDuration =
    phase === "recording" ? elapsedMs : (existingDurationMs ?? elapsedMs);

  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-800">录音</h3>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {phase === "recording" ? (
          <button
            type="button"
            onClick={stopRecording}
            className="rounded-full bg-slate-900 px-4 py-2 text-sm text-white hover:bg-slate-800"
          >
            停止录音
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void startRecording()}
            disabled={disabled || busy || phase === "requesting"}
            className="rounded-full bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {phase === "requesting"
              ? "请求麦克风权限…"
              : hasRecording
                ? "重新录音"
                : "开始录音"}
          </button>
        )}

        <span className="font-mono text-sm text-slate-600">
          {formatSeconds(displayDuration)}
        </span>

        <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
          {(uploading || transcribing || phase === "requesting") && (
            <Spinner size="sm" />
          )}
          {uploading && "正在上传录音…"}
          {!uploading && transcribing && "正在转写口语稿…"}
          {!uploading && !transcribing && phase === "requesting" && "等待麦克风权限…"}
          {!uploading && !transcribing && phase === "recording" && "录音中…"}
          {!uploading &&
            !transcribing &&
            phase === "idle" &&
            (hasRecording ? "已录制，可回听或重新录音" : "点击开始录音")}
        </span>
      </div>

      <div className="flex h-10 items-end gap-1 rounded bg-slate-50 px-3 py-2">
        {Array.from({ length: 28 }).map((_, index) => (
          <span
            key={index}
            className={`flex-1 rounded-sm ${
              phase === "recording"
                ? "animate-pulse bg-red-400"
                : hasRecording
                  ? "bg-slate-300"
                  : "bg-slate-200"
            }`}
            style={{
              height:
                phase === "recording"
                  ? `${20 + ((index * 37) % 70)}%`
                  : hasRecording
                    ? `${25 + ((index * 17) % 45)}%`
                    : "20%",
            }}
          />
        ))}
      </div>

      {audioUrl && phase !== "recording" && (
        <div className="space-y-1">
          <p className="text-xs text-slate-500">回听我的录音</p>
          <audio
            key={audioUrl}
            controls
            preload="none"
            src={audioUrl}
            className="h-9 w-full"
          />
        </div>
      )}

      {error && (
        <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}
