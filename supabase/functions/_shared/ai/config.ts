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

function envValue(name: string): string {
  return Deno.env.get(name)?.trim() ?? "";
}

type ResolvedAiEnv = {
  apiKey: string;
  baseUrl: string;
  model: string;
  provider: string;
};

function resolveAiEnv(): ResolvedAiEnv {
  const aiKey = envValue("AI_API_KEY");
  const deepseekKey = envValue("DEEPSEEK_API_KEY");
  const apiKey = aiKey || deepseekKey;

  const aiBaseUrl = envValue("AI_BASE_URL");
  const deepseekBaseUrl = envValue("DEEPSEEK_BASE_URL");
  const baseUrl =
    aiBaseUrl ||
    deepseekBaseUrl ||
    (deepseekKey ? "https://api.deepseek.com/v1" : "");

  const aiModel = envValue("AI_MODEL");
  const deepseekModel = envValue("DEEPSEEK_MODEL");
  const model =
    aiModel ||
    deepseekModel ||
    (deepseekKey || /deepseek/i.test(baseUrl) ? "deepseek-chat" : "");

  const provider =
    envValue("AI_PROVIDER") ||
    (deepseekKey || /deepseek/i.test(baseUrl) ? "deepseek" : "openai-compatible");

  return { apiKey, baseUrl, model, provider };
}

export function getAiMissingEnv(): string[] {
  const resolved = resolveAiEnv();
  const missing: string[] = [];
  if (!resolved.apiKey) missing.push("DEEPSEEK_API_KEY（或 AI_API_KEY）");
  if (!resolved.baseUrl) missing.push("AI_BASE_URL（或 DEEPSEEK_BASE_URL）");
  if (!resolved.model) missing.push("AI_MODEL（或 DEEPSEEK_MODEL）");
  return missing;
}

/** 读取服务端 AI 配置；支持现有 AI_* 变量以及 DEEPSEEK_* 变量名 */
export function getAiConfigStatus(): {
  config: AiConfig | null;
  error: string | null;
} {
  const resolved = resolveAiEnv();
  const missing = getAiMissingEnv();

  if (missing.length > 0) {
    return {
      config: null,
      error: `AI 评分服务未配置：缺少 ${missing.join(
        "、",
      )}。请在 Supabase Edge Functions Secrets 中配置后重试。`,
    };
  }

  return {
    config: {
      provider: resolved.provider,
      apiKey: resolved.apiKey,
      baseUrl: resolved.baseUrl,
      model: resolved.model,
    },
    error: null,
  };
}

export function requireAiConfig(): AiConfig {
  const { config, error } = getAiConfigStatus();
  if (!config) throw new AiConfigError(error ?? "AI 服务未配置");
  return config;
}
