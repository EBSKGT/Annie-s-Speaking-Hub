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

export function getAiMissingEnv(): string[] {
  const missing: string[] = [];
  if (!Deno.env.get("AI_API_KEY")?.trim()) missing.push("AI_API_KEY");
  if (!Deno.env.get("AI_BASE_URL")?.trim()) missing.push("AI_BASE_URL");
  if (!Deno.env.get("AI_MODEL")?.trim()) missing.push("AI_MODEL");
  return missing;
}

/** 读取服务端 AI 配置；未配置时返回可直接展示的错误文案 */
export function getAiConfigStatus(): {
  config: AiConfig | null;
  error: string | null;
} {
  const apiKey = Deno.env.get("AI_API_KEY")?.trim() ?? "";
  const baseUrl = Deno.env.get("AI_BASE_URL")?.trim() ?? "";
  const model = Deno.env.get("AI_MODEL")?.trim() ?? "";
  const provider = Deno.env.get("AI_PROVIDER")?.trim() || "openai-compatible";

  const missing = getAiMissingEnv();

  if (missing.length > 0) {
    return {
      config: null,
      error: `AI 服务未配置：缺少 ${missing.join(
        "、",
      )}。请在 Supabase Edge Functions Secrets 中配置后重试。`,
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
