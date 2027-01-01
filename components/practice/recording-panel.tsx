"use client";

import { useEffect, useRef, useState } from "react";
import type { RecordingState } from "@/lib/practice/types";

function formatSeconds(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

export default function RecordingPanel({
  onStop,
  disabled = false,
}: {
  onStop?: (elapsedMs: number) => void;
  disabled?: boolean;
}) {
  const [state, setState] = useState<RecordingState>("idle");
  const [elapsedMs, setElapsedMs] = useState(0);
  const timerRef = useRef<number | null>(null);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearTimer();
  }, []);

  function startPlaceholderRecording() {
    if (disabled || state === "recording") return;
    setElapsedMs(0);
    setState("recording");
    clearTimer();
    timerRef.current = window.setInterval(() => {
      setElapsedMs((prev) => prev + 100);
    }, 100);
  }

  function stopPlaceholderRecording() {
    if (state !== "recording") return;
    clearTimer();
    setState("done");
    onStop?.(elapsedMs);
  }

  function resetPlaceholderRecording() {
    clearTimer();
    setElapsedMs(0);
    setState("idle");
  }

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-800">录音（模板占位）</h3>
        <span className="text-xs text-slate-400">
          真实录音与权限复用将在下一步接入
        </span>
      </div>

      <div className="flex items-center gap-3">
        {state !== "recording" ? (
          <button
            type="button"
            onClick={startPlaceholderRecording}
            disabled={disabled}
            className="rounded-full bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {state === "done" ? "重新录音（占位）" : "开始录音（占位）"}
          </button>
        ) : (
          <button
            type="button"
            onClick={stopPlaceholderRecording}
            className="rounded-full bg-slate-800 px-4 py-2 text-sm text-white hover:bg-slate-900"
          >
            停止录音
          </button>
        )}

        {state === "done" && (
          <button
            type="button"
            onClick={resetPlaceholderRecording}
            className="text-xs text-slate-500 hover:underline"
          >
            重置
          </button>
        )}

        <span className="text-sm font-mono text-slate-600">
          {formatSeconds(elapsedMs)}
        </span>

        <span className="text-xs text-slate-500">
          {state === "idle" && "等待录制作答"}
          {state === "recording" && "录音中…（占位状态）"}
          {state === "done" && "录音占位完成"}
          {state === "processing" && "处理中…"}
        </span>
      </div>

      <div className="flex h-10 items-end gap-1 rounded bg-slate-50 px-3 py-2">
        {Array.from({ length: 28 }).map((_, index) => (
          <span
            key={index}
            className={`flex-1 rounded-sm ${
              state === "recording"
                ? "bg-red-400 animate-pulse"
                : state === "done"
                  ? "bg-slate-300"
                  : "bg-slate-200"
            }`}
            style={{
              height:
                state === "recording"
                  ? `${20 + ((index * 37) % 70)}%`
                  : state === "done"
                    ? `${25 + ((index * 17) % 45)}%`
                    : "20%",
            }}
          />
        ))}
      </div>
    </section>
  );
}
