"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import ConfirmDialog from "@/components/confirm-dialog";
import {
  BookIcon,
  ChevronDownIcon,
  ClipboardIcon,
  GearIcon,
  LogoutIcon,
  UserIcon,
} from "@/components/icons";
import { useAuth } from "@/lib/auth-client";
import { signOutAndRedirect } from "@/lib/logout";

export default function UserMenu() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!user) return null;
  const name = user.display_name || user.username;

  async function handleLogoutConfirm() {
    setPending(true);
    await signOutAndRedirect();
  }

  const itemClass =
    "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100";

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-2 rounded-full border border-slate-200 bg-white py-1 pl-1 pr-2.5 text-sm text-slate-800 hover:border-slate-300"
      >
        {user.avatar_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={user.avatar_url}
            alt={name}
            className="h-8 w-8 rounded-full border border-slate-200 object-cover"
          />
        ) : (
          <span className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-slate-100 text-slate-500">
            <UserIcon className="h-4 w-4" />
          </span>
        )}
        <span className="max-w-[8rem] truncate font-medium">{name}</span>
        <ChevronDownIcon className="h-3.5 w-3.5 text-slate-400" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 z-40 mt-2 w-52 overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg"
        >
          <Link
            href="/settings"
            role="menuitem"
            onClick={() => setOpen(false)}
            className={itemClass}
          >
            <GearIcon className="h-4 w-4 text-slate-500" />
            个人设置
          </Link>
          <Link
            href="/records/practice"
            role="menuitem"
            onClick={() => setOpen(false)}
            className={itemClass}
          >
            <ClipboardIcon className="h-4 w-4 text-slate-500" />
            我的做题记录
          </Link>
          <Link
            href="/records/homework"
            role="menuitem"
            onClick={() => setOpen(false)}
            className={itemClass}
          >
            <BookIcon className="h-4 w-4 text-slate-500" />
            我的作业记录
          </Link>
          {user.role === "teacher" && (
            <Link
              href="/teacher"
              role="menuitem"
              onClick={() => setOpen(false)}
              className={itemClass}
            >
              <UserIcon className="h-4 w-4 text-slate-500" />
              教师端
            </Link>
          )}
          {user.role === "admin" && (
            <Link
              href="/admin"
              role="menuitem"
              onClick={() => setOpen(false)}
              className={itemClass}
            >
              <UserIcon className="h-4 w-4 text-slate-500" />
              管理后台
            </Link>
          )}
          <div className="my-1 border-t border-slate-100" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              setConfirmOpen(true);
            }}
            className={`${itemClass} text-red-600 hover:bg-red-50`}
          >
            <LogoutIcon className="h-4 w-4" />
            退出登录
          </button>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="确定要退出登录吗？"
        confirmLabel="退出登录"
        pending={pending}
        onConfirm={() => void handleLogoutConfirm()}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
