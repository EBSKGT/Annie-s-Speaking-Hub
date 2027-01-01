import { apiFetch } from "@/lib/api-client";
import { withBase } from "@/lib/base-path";
import { supabase } from "@/lib/supabase-client";
import { clearThemePendingSync } from "@/lib/theme";

/** 清理服务端会话与本地登录态后整页跳转回首页 */
export async function signOutAndRedirect(): Promise<void> {
  try {
    await apiFetch("/api/auth/logout", { method: "POST" });
  } catch {
    // 即使接口失败也清理本地登录态
  }
  try {
    await supabase.auth.signOut();
  } catch {
    // 忽略退出异常，继续整页跳转
  } finally {
    clearThemePendingSync();
    window.location.assign(withBase("/"));
  }
}
