"use client";

import { useEffect } from "react";
import { useAuth } from "@/lib/auth-client";
import { applyTheme, DEFAULT_THEME } from "@/lib/theme";

/** 登录后把账号保存的主题同步到页面与本地缓存；未登录时沿用本地缓存主题 */
export default function ThemeProvider() {
  const { status, user } = useAuth();

  useEffect(() => {
    if (status === "authenticated" && user?.theme) {
      applyTheme(user.theme);
      return;
    }
    if (status === "unauthenticated") {
      const current = document.documentElement.getAttribute("data-theme");
      applyTheme(current ?? DEFAULT_THEME, false);
    }
  }, [status, user?.theme]);

  return null;
}
