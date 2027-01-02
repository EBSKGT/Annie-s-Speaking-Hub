export function Spinner({
  size = "md",
  className = "",
}: {
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const sizeClass =
    size === "sm" ? "h-3.5 w-3.5 border-2" : size === "lg" ? "h-7 w-7 border-[3px]" : "h-5 w-5 border-2";
  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 animate-spin rounded-full border-blue-200 border-t-blue-600 ${sizeClass} ${className}`}
    />
  );
}

/** 统一简约加载块：转圈 + 当前状态文字 */
export function LoadingState({
  label = "正在加载…",
  compact = false,
  className = "",
}: {
  label?: string;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`loading-fade flex items-center justify-center gap-2.5 text-sm text-slate-600 ${
        compact ? "py-2" : "rounded-xl border border-slate-200 bg-white/85 px-4 py-8"
      } ${className}`}
    >
      <Spinner size={compact ? "sm" : "md"} />
      <span>{label}</span>
    </div>
  );
}

/** 按钮/行内加载提示：转圈 + 文案 */
export function InlineLoading({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center justify-center gap-1.5">
      <Spinner size="sm" className="btn-spinner" />
      <span>{label}</span>
    </span>
  );
}
