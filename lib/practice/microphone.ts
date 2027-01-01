"use client";

let cachedStream: MediaStream | null = null;
let pending: Promise<MediaStream> | null = null;

export class MicrophoneError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MicrophoneError";
  }
}

function isStreamUsable(stream: MediaStream | null): stream is MediaStream {
  return Boolean(
    stream &&
      stream.active &&
      stream.getAudioTracks().some((track) => track.readyState === "live"),
  );
}

/**
 * 获取麦克风音频流（同一场练习内只请求一次权限并复用）。
 * 仅在浏览器端调用。
 */
export async function acquireMicrophone(): Promise<MediaStream> {
  if (isStreamUsable(cachedStream)) return cachedStream;
  if (!pending) {
    pending = (async () => {
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices?.getUserMedia
      ) {
        throw new MicrophoneError(
          "当前浏览器不支持麦克风录音，请使用最新版 Chrome / Edge / Safari",
        );
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
          },
        });
        cachedStream = stream;
        return stream;
      } catch (err) {
        const name = err instanceof Error ? err.name : "";
        if (name === "NotAllowedError" || name === "SecurityError") {
          throw new MicrophoneError(
            "未获得麦克风权限：请在浏览器地址栏或系统设置中允许访问麦克风后重试",
          );
        }
        if (name === "NotFoundError" || name === "DevicesNotFoundError") {
          throw new MicrophoneError("未检测到可用的麦克风设备，请检查设备后重试");
        }
        if (name === "NotReadableError") {
          throw new MicrophoneError("麦克风被其他程序占用，请关闭占用后重试");
        }
        throw new MicrophoneError(
          "无法打开麦克风，请检查系统和浏览器权限后重试",
        );
      }
    })().finally(() => {
      pending = null;
    });
  }
  return pending;
}

/** 离开本次练习页面时释放麦克风 */
export function releaseMicrophone(): void {
  if (cachedStream) {
    for (const track of cachedStream.getTracks()) {
      track.stop();
    }
    cachedStream = null;
  }
}
