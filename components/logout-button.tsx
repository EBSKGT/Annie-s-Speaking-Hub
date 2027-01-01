"use client";

import { useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { withBase } from "@/lib/base-path";
import { supabase } from "@/lib/supabase-client";

export default function LogoutButton() {
  const [pending, setPending] = useState(false);

  const handleLogout = async () => {
    setPending(true);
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
      // 整页跳转回首页，清除旧路由缓存
      window.location.assign(withBase("/"));
    }
  };

  return (
    <button
      type="button"
      onClick={handleLogout}
      disabled={pending}
      className="text-sm border border-slate-300 rounded px-3 py-1.5 hover:bg-slate-100 disabled:opacity-60"
    >
      {pending ? "正在退出…" : "退出登录"}
    </button>
  );
}
