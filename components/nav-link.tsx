"use client";

import Link from "next/link";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/icons";

const iconButtonClass =
  "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900";

/** 极简返回箭头按钮，保留可点击区域与无障碍 label */
export function BackLink({
  href,
  label = "返回",
  className = "",
}: {
  href: string;
  label?: string;
  className?: string;
}) {
  return (
    <Link
      href={href}
      aria-label={label}
      title={label}
      className={`${iconButtonClass} ${className}`.trim()}
    >
      <ChevronLeftIcon className="h-5 w-5" />
    </Link>
  );
}

/** 极简前进箭头按钮，保留可点击区域与无障碍 label */
export function ForwardLink({
  href,
  label,
  className = "",
}: {
  href: string;
  label: string;
  className?: string;
}) {
  return (
    <Link
      href={href}
      aria-label={label}
      title={label}
      className={`${iconButtonClass} ${className}`.trim()}
    >
      <ChevronRightIcon className="h-5 w-5" />
    </Link>
  );
}

/** 卡片/列表项右侧的简约尖括号指示 */
export function EnterChevron({
  label,
  className = "",
}: {
  label?: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden={label ? undefined : true}
      aria-label={label}
      title={label}
      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600 ${className}`.trim()}
    >
      <ChevronRightIcon className="h-4 w-4" />
    </span>
  );
}
