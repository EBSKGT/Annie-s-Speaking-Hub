import {
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  isSupabaseConfigured,
  supabase,
} from "@/lib/supabase-client";

/**
 * 把旧的 /api/* 路径映射到 Supabase Edge Function 与 action。
 * 组件里沿用原有 fetch 调用形式，只把 fetch 换成 apiFetch 即可。
 */
type RouteDef = {
  method: string;
  pattern: RegExp;
  fn: string;
  action: string;
  keys?: string[];
};

const ROUTES: RouteDef[] = [
  // auth
  { method: "POST", pattern: /^\/api\/auth\/login$/, fn: "auth", action: "login" },
  { method: "POST", pattern: /^\/api\/auth\/logout$/, fn: "auth", action: "logout" },
  { method: "GET", pattern: /^\/api\/auth\/me$/, fn: "auth", action: "me" },
  { method: "POST", pattern: /^\/api\/auth\/register\/start$/, fn: "auth", action: "register_start" },
  { method: "POST", pattern: /^\/api\/auth\/register\/verify-otp$/, fn: "auth", action: "register_verify_otp" },
  { method: "POST", pattern: /^\/api\/auth\/register\/resend$/, fn: "auth", action: "register_resend" },
  { method: "POST", pattern: /^\/api\/auth\/register\/complete$/, fn: "auth", action: "register_complete" },
  { method: "POST", pattern: /^\/api\/auth\/callback$/, fn: "auth", action: "callback" },

  // account / settings
  { method: "GET", pattern: /^\/api\/settings\/profile$/, fn: "account", action: "profile_get" },
  { method: "PATCH", pattern: /^\/api\/settings\/profile$/, fn: "account", action: "profile_update" },
  { method: "PATCH", pattern: /^\/api\/settings\/target-score$/, fn: "account", action: "target_score" },
  { method: "POST", pattern: /^\/api\/settings\/password$/, fn: "account", action: "password" },
  { method: "POST", pattern: /^\/api\/settings\/email$/, fn: "account", action: "email" },
  { method: "POST", pattern: /^\/api\/settings\/avatar$/, fn: "account", action: "avatar" },
  { method: "PATCH", pattern: /^\/api\/settings\/theme$/, fn: "account", action: "theme" },
  { method: "POST", pattern: /^\/api\/settings\/delete-account$/, fn: "account", action: "delete_account" },

  // admin
  { method: "GET", pattern: /^\/api\/admin\/users$/, fn: "admin", action: "users_list" },
  { method: "POST", pattern: /^\/api\/admin\/users\/([^/]+)\/approve$/, fn: "admin", action: "user_approve", keys: ["id"] },
  { method: "GET", pattern: /^\/api\/admin\/invite-codes$/, fn: "admin", action: "invite_codes_list" },
  { method: "POST", pattern: /^\/api\/admin\/invite-codes$/, fn: "admin", action: "invite_code_create" },

  // materials（注意具体路径必须排在 /:id 之前）
  { method: "GET", pattern: /^\/api\/materials$/, fn: "materials", action: "list" },
  { method: "POST", pattern: /^\/api\/materials$/, fn: "materials", action: "create" },
  { method: "POST", pattern: /^\/api\/materials\/upload-url$/, fn: "materials", action: "upload_url" },
  { method: "POST", pattern: /^\/api\/materials\/([^/]+)\/parse$/, fn: "materials-parse", action: "parse", keys: ["id"] },
  { method: "POST", pattern: /^\/api\/materials\/([^/]+)\/publish$/, fn: "materials-publish", action: "publish", keys: ["id"] },
  { method: "GET", pattern: /^\/api\/materials\/([^/]+)\/file$/, fn: "materials", action: "file", keys: ["id"] },
  { method: "GET", pattern: /^\/api\/materials\/([^/]+)$/, fn: "materials", action: "detail", keys: ["id"] },
  { method: "PATCH", pattern: /^\/api\/materials\/([^/]+)$/, fn: "materials", action: "update_season", keys: ["id"] },
  { method: "DELETE", pattern: /^\/api\/materials\/([^/]+)$/, fn: "materials", action: "delete", keys: ["id"] },

  // learning
  { method: "GET", pattern: /^\/api\/topics$/, fn: "learning", action: "topics_list" },
  { method: "GET", pattern: /^\/api\/topics\/([^/]+)$/, fn: "learning", action: "topic_detail", keys: ["id"] },
  { method: "GET", pattern: /^\/api\/handouts$/, fn: "learning", action: "handouts_list" },
  { method: "GET", pattern: /^\/api\/questions\/([^/]+)\/corpus$/, fn: "learning", action: "corpus_list", keys: ["id"] },

  // practice
  { method: "GET", pattern: /^\/api\/practice\/topics$/, fn: "practice", action: "topics" },
  { method: "GET", pattern: /^\/api\/practice\/config-status$/, fn: "practice", action: "config_status" },
  { method: "GET", pattern: /^\/api\/records\/practice$/, fn: "practice", action: "history_list" },
  { method: "GET", pattern: /^\/api\/practice\/sessions$/, fn: "practice", action: "session_latest" },
  { method: "POST", pattern: /^\/api\/practice\/sessions$/, fn: "practice", action: "session_create" },
  { method: "POST", pattern: /^\/api\/practice\/sessions\/([^/]+)\/answers\/([^/]+)\/audio$/, fn: "practice", action: "answer_audio", keys: ["id", "answerId"] },
  { method: "PATCH", pattern: /^\/api\/practice\/sessions\/([^/]+)\/answers\/([^/]+)$/, fn: "practice", action: "answer_update", keys: ["id", "answerId"] },
  { method: "POST", pattern: /^\/api\/practice\/sessions\/([^/]+)\/answers\/([^/]+)\/transcribe$/, fn: "practice-transcribe", action: "transcribe", keys: ["id", "answerId"] },
  { method: "POST", pattern: /^\/api\/practice\/sessions\/([^/]+)\/answers\/([^/]+)\/score$/, fn: "practice-score", action: "score", keys: ["id", "answerId"] },
  { method: "GET", pattern: /^\/api\/practice\/sessions\/([^/]+)$/, fn: "practice", action: "session_detail", keys: ["id"] },
  { method: "PATCH", pattern: /^\/api\/practice\/sessions\/([^/]+)$/, fn: "practice", action: "session_update", keys: ["id"] },

  // classes / oral homework
  { method: "GET", pattern: /^\/api\/classes$/, fn: "classes", action: "class_list" },
  { method: "POST", pattern: /^\/api\/classes$/, fn: "classes", action: "class_create" },
  { method: "POST", pattern: /^\/api\/classes\/avatar$/, fn: "classes", action: "class_avatar" },
  { method: "POST", pattern: /^\/api\/classes\/join$/, fn: "classes", action: "class_join" },
  { method: "GET", pattern: /^\/api\/classes\/available-topics$/, fn: "classes", action: "available_topics" },
  { method: "GET", pattern: /^\/api\/student\/classes$/, fn: "classes", action: "student_class_list" },
  { method: "POST", pattern: /^\/api\/classes\/([^/]+)\/assignments$/, fn: "classes", action: "assignment_create", keys: ["id"] },
  { method: "GET", pattern: /^\/api\/classes\/([^/]+)$/, fn: "classes", action: "class_detail", keys: ["id"] },
  { method: "PATCH", pattern: /^\/api\/classes\/([^/]+)$/, fn: "classes", action: "class_update", keys: ["id"] },
  { method: "GET", pattern: /^\/api\/assignments\/([^/]+)$/, fn: "classes", action: "assignment_detail", keys: ["id"] },
  { method: "POST", pattern: /^\/api\/assignments\/([^/]+)\/start$/, fn: "classes", action: "homework_start", keys: ["id"] },
  { method: "GET", pattern: /^\/api\/homework$/, fn: "classes", action: "homework_list" },
  { method: "GET", pattern: /^\/api\/homework\/([^/]+)$/, fn: "classes", action: "homework_detail", keys: ["id"] },
  { method: "GET", pattern: /^\/api\/submissions\/([^/]+)$/, fn: "classes", action: "submission_detail", keys: ["id"] },
  { method: "POST", pattern: /^\/api\/submissions\/([^/]+)\/review$/, fn: "classes", action: "submission_review", keys: ["id"] },
];

// 仅合并“正在进行中”的相同 GET 请求，完成后立即清除，不缓存过期数据
const inflightGetRequests = new Map<string, Promise<Response>>();

function jsonError(status: number, message: string, code?: string): Response {
  return new Response(JSON.stringify(code ? { error: message, code } : { error: message }), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

/** 把异常转换为可展示的具体原因，避免页面只显示笼统的“网络异常” */
export function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim()) return err.message;
  return fallback;
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function resolveRoute(method: string, pathname: string) {
  for (const route of ROUTES) {
    if (route.method !== method) continue;
    const match = route.pattern.exec(pathname);
    if (match) return { route, match };
  }
  return null;
}

/**
 * 调用 Supabase Edge Function 的客户端封装：
 * - 自动附带当前 Supabase Auth 的 access token（Bearer）
 * - 自动把 FormData 里的文件序列化为 base64 JSON（Edge Function 侧再解码）
 */
export async function apiFetch(
  input: string,
  init: RequestInit = {},
): Promise<Response> {
  if (!isSupabaseConfigured) {
    return jsonError(503, "Supabase 未配置：缺少 NEXT_PUBLIC_SUPABASE_URL 或 NEXT_PUBLIC_SUPABASE_ANON_KEY");
  }
  if (!/^https?:\/\//i.test(SUPABASE_URL)) {
    return jsonError(
      503,
      `NEXT_PUBLIC_SUPABASE_URL 配置格式不正确（需以 https:// 开头）：${SUPABASE_URL}`,
    );
  }

  const method = (init.method ?? "GET").toUpperCase();
  const url = new URL(input, "http://placeholder.local");
  const resolved = resolveRoute(method, url.pathname);
  if (!resolved) {
    return jsonError(404, `接口不存在：${method} ${url.pathname}`);
  }
  const { route, match } = resolved;

  const params: Record<string, string> = {};
  (route.keys ?? []).forEach((key, index) => {
    params[key] = decodeURIComponent(match[index + 1] ?? "");
  });
  const query: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    query[key] = value;
  });

  let body: Record<string, unknown> = {};
  if (init.body instanceof FormData) {
    for (const [key, value] of init.body.entries()) {
      if (typeof value === "string") {
        body[key] = value;
      } else {
        body[`${key}_name`] = value.name;
        body[`${key}_type`] = value.type;
        body[`${key}_base64`] = await blobToBase64(value);
      }
    }
  } else if (typeof init.body === "string" && init.body.trim()) {
    try {
      const parsed = JSON.parse(init.body);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        body = parsed as Record<string, unknown>;
      }
    } catch {
      // 忽略非法 JSON，交给服务端按空 body 校验
    }
  }

  let accessToken = "";
  try {
    const { data } = await supabase.auth.getSession();
    accessToken = data.session?.access_token ?? "";
  } catch {
    accessToken = "";
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    apikey: SUPABASE_ANON_KEY,
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  const endpoint = `${SUPABASE_URL.replace(/\/+$/, "")}/functions/v1/${route.fn}`;
  const longRunning = new Set([
    "practice-transcribe",
    "practice-score",
    "materials-parse",
    "materials-publish",
  ]);
  const timeoutMs = longRunning.has(route.fn) ? 120_000 : 25_000;

  const runFetch = async (): Promise<Response> => {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const onExternalAbort = () => controller.abort();
    if (init.signal) {
      if (init.signal.aborted) controller.abort();
      else init.signal.addEventListener("abort", onExternalAbort, { once: true });
    }
    try {
      return await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: route.action,
          params,
          query,
          body,
        }),
        cache: "no-store",
        signal: controller.signal,
      });
    } catch (err) {
      if (timedOut) {
        return jsonError(
          504,
          `请求超时（${Math.round(timeoutMs / 1000)} 秒）：Edge Function「${route.fn}」没有返回结果。请稍后重试，或检查 Supabase 项目与网络状态。`,
          "timeout",
        );
      }
      if (init.signal?.aborted) {
        return jsonError(499, "请求已取消", "aborted");
      }
      const reason = err instanceof Error ? err.message : String(err);
      return jsonError(
        503,
        `请求 Edge Function「${route.fn}」失败：${reason}（地址：${endpoint}）。请检查网络、Supabase 项目是否正常、函数是否已部署及 CORS 配置。`,
        "network_error",
      );
    } finally {
      clearTimeout(timer);
      init.signal?.removeEventListener("abort", onExternalAbort);
    }
  };

  let res: Response;
  if (method === "GET") {
    // 合并并发中的相同 GET 请求，避免页面重复挂载/重复点击触发多次网络请求
    const key = `${route.fn}:${route.action}:${url.pathname}${url.search}:${accessToken.slice(-12)}`;
    let pending = inflightGetRequests.get(key);
    if (!pending) {
      pending = runFetch().finally(() => {
        inflightGetRequests.delete(key);
      });
      inflightGetRequests.set(key, pending);
    }
    res = (await pending).clone();
  } else {
    res = await runFetch();
  }

  if (res.ok) return res;

  const rawText = await res.text().catch(() => "");
  let data: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(rawText);
    if (parsed && typeof parsed === "object") {
      data = parsed as Record<string, unknown>;
    }
  } catch {
    // 非 JSON（例如网关 404/502 页面），下面统一整理为可读错误
  }
  const serverMessage =
    typeof data.error === "string"
      ? data.error
      : typeof data.message === "string"
        ? data.message
        : "";
  let message = serverMessage || rawText.trim().slice(0, 300) || `HTTP ${res.status}`;

  if (serverMessage === "不支持的操作") {
    message = `Edge Function「${route.fn}」不支持操作「${route.action}」（HTTP ${res.status}），通常表示云端函数不是最新版本，请重新部署 Edge Functions。`;
  } else if (
    res.status === 404 &&
    /Requested function was not found/i.test(serverMessage || rawText)
  ) {
    message = `Edge Function「${route.fn}」尚未部署（HTTP 404）：Requested function was not found。`;
  } else if (/Invalid API key|Invalid JWT|no API key/i.test(serverMessage || rawText)) {
    message = `Edge Function「${route.fn}」API Key 校验失败（HTTP ${res.status}）：请确认 NEXT_PUBLIC_SUPABASE_ANON_KEY 与当前 Supabase 项目匹配（sb_publishable_ 与 eyJ 旧 key 不可混用），并确认已关闭网关层 verify_jwt。原始信息：${serverMessage || rawText.trim().slice(0, 160)}`;
  } else if (res.status === 401 && !serverMessage) {
    message = `Edge Function「${route.fn}」鉴权失败（HTTP 401）：可能是登录会话已过期、apikey 与项目不匹配，或网关开启了 verify_jwt。`;
  } else if (res.status >= 500 && serverMessage === "服务暂时不可用，请稍后再试") {
    message = `Edge Function「${route.fn}」服务端处理失败（HTTP ${res.status}）：常见原因是数据库迁移未执行/字段不存在、环境变量缺失或 SQL 错误，请查看 Supabase Edge Functions 日志。`;
  } else if (!serverMessage) {
    message = rawText.trim()
      ? `Edge Function「${route.fn}」返回 HTTP ${res.status}：${rawText
          .trim()
          .slice(0, 200)}`
      : `Edge Function「${route.fn}」返回 HTTP ${res.status}（空响应）`;
  }

  const code = typeof data.code === "string" ? data.code : undefined;
  return jsonError(res.status, message, code);
}
