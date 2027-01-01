export const THEME_STORAGE_KEY = "annie-speaking-hub-theme";

export const THEMES = [
  {
    id: "blue-pink",
    label: "蓝粉白黑",
    colors: ["#2563eb", "#ec4899", "#ffffff", "#111827"],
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
  return value === "red-white" || value === "blue-white"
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
