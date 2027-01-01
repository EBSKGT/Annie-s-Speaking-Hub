import { authorize, type AuthUser, type Role } from "./auth.ts";

export class HttpError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
  }
}

const DEFAULT_ORIGINS = [
  "https://ebskgt.github.io",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
];

function allowedOrigins(): string[] {
  const extra = (Deno.env.get("ALLOWED_ORIGINS") ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  return [...DEFAULT_ORIGINS, ...extra];
}

export function corsHeaders(req?: Request): Record<string, string> {
  const origin = req?.headers.get("Origin") ?? "";
  const allowed = allowedOrigins();
  const allowOrigin = allowed.includes(origin) ? origin : allowed[0];
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

export function withCors(res: Response, req: Request): Response {
  const headers = new Headers(res.headers);
  for (const [key, value] of Object.entries(corsHeaders(req))) {
    if (!headers.has(key)) headers.set(key, value);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

export function handleOptions(req: Request): Response | null {
  if (req.method !== "OPTIONS") return null;
  return new Response(null, { status: 204, headers: corsHeaders(req) });
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

export function fail(message: string, status = 400, code?: string): Response {
  return json(code ? { error: message, code } : { error: message }, status);
}

export type ApiPayload = {
  action: string;
  params: Record<string, string>;
  query: Record<string, string>;
  body: Record<string, unknown>;
};

export type ActionContext = {
  req: Request;
  authorize: (roles: Role[]) => Promise<AuthUser>;
};

export type Handler = (
  payload: ApiPayload,
  ctx: ActionContext,
) => Promise<Response> | Response;

function asStringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object") return {};
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (item === undefined || item === null) continue;
    out[key] = typeof item === "string" ? item : String(item);
  }
  return out;
}

export async function parseApiRequest(req: Request): Promise<ApiPayload> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new HttpError("请求格式不正确", 400);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new HttpError("请求格式不正确", 400);
  }
  const obj = raw as Record<string, unknown>;
  const action = typeof obj.action === "string" ? obj.action : "";
  if (!action) throw new HttpError("缺少 action 参数", 400);
  return {
    action,
    params: asStringRecord(obj.params),
    query: asStringRecord(obj.query),
    body:
      obj.body && typeof obj.body === "object" && !Array.isArray(obj.body)
        ? (obj.body as Record<string, unknown>)
        : {},
  };
}

/** 把 base64 字符串解码为字节数组（用于头像等小文件上传） */
export function decodeBase64(value: unknown): Uint8Array {
  if (typeof value !== "string" || !value) return new Uint8Array();
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function handleKnownError(err: unknown, tag: string): Response {
  if (err instanceof HttpError) {
    return fail(err.message, err.status, err.code);
  }
  if (err instanceof Error) {
    if (err.name === "AuthConfigError") {
      return fail(err.message, 503, "auth_not_configured");
    }
    if (
      err.message.startsWith("数据库未配置") ||
      err.message.startsWith("存储未配置")
    ) {
      return fail(err.message, 503);
    }
  }
  console.error(`[${tag}]`, err);
  return fail("服务暂时不可用，请稍后再试", 500);
}

/** 统一的 Edge Function 入口：处理 CORS、解析 payload、分发 action、映射错误 */
export function defineFunction(
  handlers: Record<string, Handler>,
  tag = "function",
): (req: Request) => Promise<Response> {
  return async (req: Request): Promise<Response> => {
    const preflight = handleOptions(req);
    if (preflight) return preflight;
    if (req.method !== "POST") {
      return withCors(fail("请求方法不正确", 405), req);
    }
    try {
      const payload = await parseApiRequest(req);
      const handler = handlers[payload.action];
      if (!handler) {
        return withCors(fail("不支持的操作", 400), req);
      }
      const ctx: ActionContext = {
        req,
        authorize: (roles: Role[]) => authorize(req, roles),
      };
      const res = await handler(payload, ctx);
      return withCors(res, req);
    } catch (err) {
      return withCors(handleKnownError(err, tag), req);
    }
  };
}
