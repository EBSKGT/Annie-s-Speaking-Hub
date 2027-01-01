import { createClient } from "@supabase/supabase-js";

// 这两个变量是 NEXT_PUBLIC_ 前缀，Next.js 会在构建时内联到静态产物中；
// 这里只使用 anon key，绝不能把 service_role key 放进前端。
export const SUPABASE_URL = (
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""
).trim();
export const SUPABASE_ANON_KEY = (
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? ""
).trim();

export const isSupabaseConfigured = Boolean(
  SUPABASE_URL && SUPABASE_ANON_KEY,
);

export const supabase = createClient(
  SUPABASE_URL || "https://placeholder.supabase.co",
  SUPABASE_ANON_KEY || "placeholder-anon-key",
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storageKey: "annie-speaking-hub-auth",
    },
  },
);
