export const THEME_STORAGE_KEY = "annie-speaking-hub-theme";
export const THEME_PENDING_KEY = "annie-speaking-hub-theme-pending-sync";

export const THEMES = [
  {
    id: "blue-pink",
    label: "淡蓝淡粉",
    colors: ["#f7fbff", "#bfe3fb", "#f9a8d4", "#111827"],
  },
  {
    id: "red-white",
    label: "红白黑",
    colors: ["#dc2626", "#991b1b", "#ffffff", "#111827"],
  },
  {
    id: "blue-white",
    label: "蓝白黑",
    colors: ["#2563eb", "#1d4ed8", "#ffffff", "#111827"],
  },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

export const DEFAULT_THEME: ThemeId = "blue-pink";

export function normalizeTheme(value: unknown): ThemeId {
  return value === "red-white" || value === "blue-white" || value === "blue-pink"
    ? value
    : DEFAULT_THEME;
}

export function readStoredTheme(): ThemeId {
  if (typeof window === "undefined") return DEFAULT_THEME;
  try {
    return normalizeTheme(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME;
  }
}

/** 本地主题是否还未同步成功到账号（用于刷新时避免被旧的服务端主题覆盖） */
export function hasPendingThemeSync(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(THEME_PENDING_KEY) === "1";
  } catch {
    return false;
  }
}

export function markThemePendingSync(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(THEME_PENDING_KEY, "1");
  } catch {
    // 忽略本地缓存失败
  }
}

export function clearThemePendingSync(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(THEME_PENDING_KEY);
  } catch {
    // 忽略本地缓存失败
  }
}

export function applyTheme(value: unknown, persist = true): ThemeId {
  const theme = normalizeTheme(value);
  if (typeof document !== "undefined") {
    document.documentElement.setAttribute("data-theme", theme);
  }
  if (persist && typeof window !== "undefined") {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // 本地缓存失败不影响当前会话主题
    }
  }
  return theme;
}
