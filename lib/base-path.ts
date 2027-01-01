/** GitHub Pages 子路径部署前缀（与 next.config.ts 的 basePath 保持一致） */
export const BASE_PATH = "/Annie-s-Speaking-Hub";

/** 给需要整页跳转/静态资源访问的绝对路径补上 basePath */
export function withBase(path: string): string {
  if (!path.startsWith("/")) return `${BASE_PATH}/${path}`;
  // 已经带前缀时直接返回，避免重复拼接 /Annie-s-Speaking-Hub
  if (path === BASE_PATH || path.startsWith(`${BASE_PATH}/`)) return path;
  if (path === "/") return `${BASE_PATH}/`;
  return `${BASE_PATH}${path}`;
}
