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

function jsonError(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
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

  try {
    return await fetch(
      `${SUPABASE_URL.replace(/\/+$/, "")}/functions/v1/${route.fn}`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: route.action,
          params,
          query,
          body,
        }),
        cache: "no-store",
      },
    );
  } catch {
    return jsonError(503, "网络异常，请检查网络后重试");
  }
}
