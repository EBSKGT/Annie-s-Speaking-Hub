import "server-only";

export type AiConfig = {
  provider: string;
  apiKey: string;
  baseUrl: string;
  model: string;
};

export class AiConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiConfigError";
  }
}

/** 读取服务端 AI 配置；未配置时返回可直接展示的错误文案 */
export function getAiConfigStatus(): {
  config: AiConfig | null;
  error: string | null;
} {
  const apiKey = process.env.AI_API_KEY?.trim() ?? "";
  const baseUrl = process.env.AI_BASE_URL?.trim() ?? "";
  const model = process.env.AI_MODEL?.trim() ?? "";
  const provider = process.env.AI_PROVIDER?.trim() || "openai-compatible";

  const missing: string[] = [];
  if (!apiKey) missing.push("AI_API_KEY");
  if (!baseUrl) missing.push("AI_BASE_URL");
  if (!model) missing.push("AI_MODEL");

  if (missing.length > 0) {
    return {
      config: null,
      error: `AI 服务未配置：请在 .env.local 中设置 ${missing.join(
        "、",
      )}（参考 .env.example），保存后重启开发服务再试。`,
    };
  }

  return {
    config: { provider, apiKey, baseUrl, model },
    error: null,
  };
}

export function requireAiConfig(): AiConfig {
  const { config, error } = getAiConfigStatus();
  if (!config) throw new AiConfigError(error ?? "AI 服务未配置");
  return config;
}
