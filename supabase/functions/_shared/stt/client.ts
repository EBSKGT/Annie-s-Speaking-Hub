export type SttConfig = {
  apiKey: string;
  baseUrl: string;
  model: string;
};

export class SttConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SttConfigError";
  }
}

export class SttRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SttRequestError";
  }
}

export function getSttMissingEnv(): string[] {
  const missing: string[] = [];
  if (!Deno.env.get("STT_API_KEY")?.trim()) missing.push("STT_API_KEY");
  if (!Deno.env.get("STT_BASE_URL")?.trim()) missing.push("STT_BASE_URL");
  if (!Deno.env.get("STT_MODEL")?.trim()) missing.push("STT_MODEL");
  return missing;
}

/** 读取服务端语音转写（STT）配置；未配置时返回可直接展示的提示 */
export function getSttConfigStatus(): {
  config: SttConfig | null;
  error: string | null;
} {
  const apiKey = Deno.env.get("STT_API_KEY")?.trim() ?? "";
  const baseUrl = Deno.env.get("STT_BASE_URL")?.trim() ?? "";
  const model = Deno.env.get("STT_MODEL")?.trim() ?? "";
  const missing = getSttMissingEnv();
  if (missing.length > 0) {
    return {
      config: null,
      error: `语音转写服务未配置：缺少 ${missing.join(
        "、",
      )}。请在 Supabase Edge Functions Secrets 中配置后重试；未配置期间可在录音上传后手动填写口语稿。`,
    };
  }
  return { config: { apiKey, baseUrl, model }, error: null };
}

function transcriptionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, "");
  if (/\/audio\/transcriptions$/i.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.pathname === "" || parsed.pathname === "/") {
      // 常见配置只填写域名时自动补全 OpenAI 兼容接口的 /v1 前缀
      return `${trimmed}/v1/audio/transcriptions`;
    }
  } catch {
    // 非法 URL 保留原样，让请求阶段返回明确错误
  }
  return `${trimmed}/audio/transcriptions`;
}

function sttErrorHint(status: number): string {
  if (status === 401 || status === 403) {
    return "请检查 STT_API_KEY 是否正确、是否有语音转写权限";
  }
  if (status === 404) {
    return "请检查 STT_BASE_URL 是否正确（OpenAI 兼容接口通常为 https://api.openai.com/v1）";
  }
  if (status === 400 || status === 415 || status === 422) {
    return "请检查 STT_MODEL 是否支持语音转写，以及音频格式是否被服务支持";
  }
  if (status === 413) {
    return "录音文件过大，请缩短录音后重试";
  }
  if (status === 429) {
    return "语音转写服务频率或额度受限，请稍后重试";
  }
  if (status >= 500) {
    return "语音转写服务暂时不可用，请稍后重试";
  }
  return "";
}

function extFromMime(mime: string): string {
  const base = mime.split(";")[0].trim().toLowerCase();
  if (base === "audio/webm") return "webm";
  if (base === "audio/ogg") return "ogg";
  if (base === "audio/mp4" || base === "audio/x-m4a") return "m4a";
  if (base === "audio/mpeg") return "mp3";
  if (base === "audio/wav") return "wav";
  if (base === "audio/aac") return "aac";
  return "webm";
}

function extractTranscriptText(data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const record = data as {
    text?: unknown;
    transcript?: unknown;
    output?: { text?: unknown };
    data?: { text?: unknown };
  };
  if (typeof record.text === "string") return record.text;
  if (typeof record.transcript === "string") return record.transcript;
  if (typeof record.output?.text === "string") return record.output.text;
  if (typeof record.data?.text === "string") return record.data.text;
  return "";
}

/**
 * 调用 OpenAI 兼容的语音转写接口（/audio/transcriptions）。
 * 服务端执行，密钥不会进入前端；音频从 Supabase Storage 读取后以 multipart 上传。
 */
export async function transcribeAudio(input: {
  data: ArrayBuffer;
  mime: string;
  timeoutMs?: number;
}): Promise<string> {
  const { config, error } = getSttConfigStatus();
  if (!config) throw new SttConfigError(error ?? "语音转写服务未配置");

  const mime = input.mime.split(";")[0].trim().toLowerCase() || "audio/webm";
  const filename = `answer.${extFromMime(mime)}`;
  const timeoutMs = input.timeoutMs ?? 120_000;

  const form = new FormData();
  form.append(
    "file",
    new Blob([new Uint8Array(input.data)], { type: mime }),
    filename,
  );
  form.append("model", config.model);
  form.append("language", "en");
  form.append("response_format", "json");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const url = transcriptionsUrl(config.baseUrl);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}` },
      body: form,
      signal: controller.signal,
      cache: "no-store",
    });
    const rawText = await response.text();
    if (!response.ok) {
      const snippet = rawText.slice(0, 300).replace(/\s+/g, " ").trim();
      const hint = sttErrorHint(response.status);
      throw new SttRequestError(
        `语音转写服务返回错误（HTTP ${response.status}，地址 ${url}，模型 ${
          config.model
        }）：${snippet || "无详细信息"}${hint ? `。${hint}` : ""}`,
      );
    }
    let data: unknown;
    try {
      data = JSON.parse(rawText);
    } catch {
      const plain = rawText.trim();
      if (plain && !/^\s*</.test(plain)) {
        // 部分兼容服务忽略 response_format=json 直接返回纯文本
        return plain;
      }
      throw new SttRequestError(
        `语音转写服务返回的内容不是合法 JSON（地址 ${url}），请检查 STT_BASE_URL 是否为 OpenAI 兼容接口`,
      );
    }
    const text = extractTranscriptText(data).trim();
    if (!text) {
      throw new SttRequestError(
        "语音转写未识别到有效内容，请重新录音或手动填写口语稿",
      );
    }
    return text;
  } catch (err) {
    if (err instanceof SttConfigError || err instanceof SttRequestError) {
      throw err;
    }
    if (err instanceof Error && err.name === "AbortError") {
      throw new SttRequestError(
        `语音转写超时（超过 ${Math.round(timeoutMs / 1000)} 秒），请重试`,
      );
    }
    throw new SttRequestError(
      `调用语音转写服务失败：${err instanceof Error ? err.message : "网络异常"}`,
    );
  } finally {
    clearTimeout(timer);
  }
}
