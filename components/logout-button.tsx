"use client";

import { useState } from "react";
import ConfirmDialog from "@/components/confirm-dialog";
import { signOutAndRedirect } from "@/lib/logout";

export default function LogoutButton({
  className = "text-sm border border-slate-300 rounded px-3 py-1.5 hover:bg-slate-100 disabled:opacity-60",
}: {
  className?: string;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pending, setPending] = useState(false);

  async function handleConfirm() {
    setPending(true);
    await signOutAndRedirect();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setConfirmOpen(true)}
        className={className}
      >
        退出登录
      </button>
      <ConfirmDialog
        open={confirmOpen}
        title="确定要退出登录吗？"
        confirmLabel="退出登录"
        pending={pending}
        onConfirm={() => void handleConfirm()}
        onCancel={() => setConfirmOpen(false)}
      />
    </>
  );
}
