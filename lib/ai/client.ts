import "server-only";
import { AiConfigError, requireAiConfig } from "./config";

export class AiRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiRequestError";
  }
}

function chatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, "");
  if (trimmed.endsWith("/chat/completions")) return trimmed;
  return `${trimmed}/chat/completions`;
}

type ChatContentPart = { type?: string; text?: unknown };

function extractMessageContent(data: unknown): string {
  const choices = (data as { choices?: unknown[] })?.choices;
  if (!Array.isArray(choices) || choices.length === 0) return "";
  const message = (choices[0] as { message?: { content?: unknown } })?.message;
  const content = message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part: ChatContentPart) =>
        typeof part?.text === "string" ? part.text : "",
      )
      .join("");
  }
  return "";
}

/**
 * 调用 OpenAI 兼容的 /chat/completions 接口，返回模型输出的文本内容。
 * 不引入额外 SDK，方便后续替换 AI 服务商（只需改环境变量）。
 */
export async function requestChatCompletion(input: {
  system: string;
  user: string;
  temperature?: number;
  timeoutMs?: number;
}): Promise<string> {
  const config = requireAiConfig();
  const timeoutMs = input.timeoutMs ?? 120_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(chatCompletionsUrl(config.baseUrl), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        temperature: input.temperature ?? 0.2,
        stream: false,
        messages: [
          { role: "system", content: input.system },
          { role: "user", content: input.user },
        ],
      }),
      signal: controller.signal,
      cache: "no-store",
    });

    const rawText = await response.text();
    if (!response.ok) {
      const snippet = rawText.slice(0, 300).replace(/\s+/g, " ").trim();
      throw new AiRequestError(
        `AI 服务返回错误（HTTP ${response.status}）：${
          snippet || "无详细信息"
        }`,
      );
    }

    let data: unknown;
    try {
      data = JSON.parse(rawText);
    } catch {
      throw new AiRequestError("AI 服务返回的内容不是合法 JSON");
    }

    const content = extractMessageContent(data).trim();
    if (!content) {
      throw new AiRequestError("AI 服务未返回解析内容");
    }
    return content;
  } catch (err) {
    if (err instanceof AiConfigError || err instanceof AiRequestError) {
      throw err;
    }
    if (err instanceof Error && err.name === "AbortError") {
      throw new AiRequestError(
        `AI 解析超时（超过 ${Math.round(timeoutMs / 1000)} 秒），请重试或更换更快的模型`,
      );
    }
    throw new AiRequestError(
      `调用 AI 服务失败：${err instanceof Error ? err.message : "网络异常"}`,
    );
  } finally {
    clearTimeout(timer);
  }
}
