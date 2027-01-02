"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { apiFetch } from "@/lib/api-client";
import { LoadingState } from "@/components/loading-state";
import { withBase } from "@/lib/base-path";
import { isSupabaseConfigured, supabase } from "@/lib/supabase-client";

export type Role = "student" | "teacher" | "admin";

export type AuthUser = {
  id: number;
  username: string;
  display_name: string;
  role: Role;
  is_approved: boolean;
  is_active: boolean;
  class_id: string | null;
  email: string | null;
  avatar_url: string | null;
  target_score: number | null;
  theme: string | null;
  registration_status: string | null;
};

export function homePathForRole(role: string): string {
  if (role === "admin") return "/admin";
  if (role === "teacher") return "/teacher";
  return "/student";
}

type AuthStatus = "loading" | "authenticated" | "unauthenticated" | "error";

type AuthContextValue = {
  status: AuthStatus;
  user: AuthUser | null;
  error: string;
  reload: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue>({
  status: "loading",
  user: null,
  error: "",
  reload: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [error, setError] = useState("");

  const loadingRef = useRef<Promise<void> | null>(null);

  const loadProfile = useCallback(async () => {
    // 避免初始加载与 onAuthStateChange 同时触发重复的 /api/auth/me 请求
    if (loadingRef.current) return loadingRef.current;
    const task = (async () => {
      if (!isSupabaseConfigured) {
        setUser(null);
        setError("缺少 Supabase 构建变量，请联系管理员检查部署配置");
        setStatus("error");
        return;
      }
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        if (!sessionData.session) {
          setUser(null);
          setError("");
          setStatus("unauthenticated");
          return;
        }
        const res = await apiFetch("/api/auth/me");
        const data = await res.json().catch(() => ({}));
        if (res.status === 401) {
          await supabase.auth.signOut().catch(() => {});
          setUser(null);
          setError("");
          setStatus("unauthenticated");
          return;
        }
        if (!res.ok || !data.user) {
          setError(data.error ?? "账号信息加载失败，请刷新重试");
          setStatus("error");
          return;
        }
        setUser(data.user as AuthUser);
        setError("");
        setStatus("authenticated");
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "账号信息加载失败，请刷新重试",
        );
        setStatus("error");
      }
    })().finally(() => {
      loadingRef.current = null;
    });
    loadingRef.current = task;
    return task;
  }, []);

  useEffect(() => {
    // 延后启动，避免在 effect 内同步 setState 造成级联渲染
    const timer = window.setTimeout(() => {
      void loadProfile();
    }, 0);
    if (!isSupabaseConfigured) {
      return () => window.clearTimeout(timer);
    }
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        window.setTimeout(() => {
          setUser(null);
          setStatus("unauthenticated");
        }, 0);
      } else if (event === "SIGNED_IN" || event === "USER_UPDATED") {
        // 延后一帧，避免在 supabase 回调中同步调用其他 auth 方法导致锁等待
        window.setTimeout(() => {
          void loadProfile();
        }, 0);
      }
    });
    return () => {
      window.clearTimeout(timer);
      sub.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, error, reload: loadProfile }),
    [status, user, error, loadProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}

/** 客户端页面守卫：未登录/未审批/角色不符时整页跳转 */
export function RequireAuth({
  roles,
  children,
}: {
  roles: Role[];
  children: (user: AuthUser) => ReactNode;
}) {
  const { status, user, error, reload } = useAuth();
  const rolesKey = roles.join(",");

  useEffect(() => {
    const allowed = rolesKey.split(",");
    if (status === "unauthenticated") {
      window.location.replace(withBase("/"));
      return;
    }
    if (status === "authenticated" && user) {
      if (!user.is_active || !user.is_approved) {
        window.location.replace(withBase("/"));
        return;
      }
      if (!allowed.includes(user.role)) {
        window.location.replace(withBase(homePathForRole(user.role)));
      }
    }
  }, [status, user, rolesKey]);

  if (status === "loading") {
    return <LoadingState label="正在确认登录状态…" />;
  }
  if (status === "error") {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 space-y-2">
        <p>{error || "登录状态检查失败，请刷新重试"}</p>
        <button
          type="button"
          onClick={() => void reload()}
          className="rounded border border-red-300 bg-white px-3 py-1 text-red-700 hover:bg-red-50"
        >
          重试
        </button>
      </div>
    );
  }
  if (!user || !user.is_approved || !roles.includes(user.role)) {
    return <LoadingState label="正在跳转…" />;
  }
  return <>{children(user)}</>;
}
