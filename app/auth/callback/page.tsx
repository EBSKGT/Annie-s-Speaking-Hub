"use client";

import { useEffect, useState } from "react";
import { LoadingState } from "@/components/loading-state";
import { BackLink } from "@/components/nav-link";
import { apiFetch } from "@/lib/api-client";

export default function AuthCallbackPage() {
  const [status, setStatus] = useState<"loading" | "success" | "error">(
    "loading",
  );
  const [message, setMessage] = useState("正在确认邮箱修改…");

  useEffect(() => {
    let cancelled = false;
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const query = new URLSearchParams(window.location.search);
    const errorDescription =
      hash.get("error_description") ?? query.get("error_description");
    const accessToken = hash.get("access_token") ?? query.get("access_token");
    const refreshToken =
      hash.get("refresh_token") ?? query.get("refresh_token");

    async function run() {
      if (errorDescription) {
        throw new Error(errorDescription);
      }
      if (!accessToken || !refreshToken) {
        throw new Error(
          "确认链接无效或已过期，请返回个人设置重新发送邮箱确认邮件。",
        );
      }
      const res = await apiFetch("/api/auth/callback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          access_token: accessToken,
          refresh_token: refreshToken,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error ?? "邮箱确认失败，请返回个人设置重试");
      }
      if (!cancelled) {
        setStatus("success");
        setMessage(
          data.email ? `邮箱已修改为 ${data.email}` : "邮箱修改成功",
        );
      }
    }

    run().catch((err) => {
      if (!cancelled) {
        setStatus("error");
        setMessage(
          err instanceof Error
            ? err.message
            : "邮箱确认失败，请返回个人设置重试",
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="min-h-screen flex items-center justify-center p-8 bg-slate-50 text-slate-900">
      <div className="w-full max-w-sm bg-white p-6 rounded-lg shadow space-y-4 text-center">
        <h1 className="text-xl font-bold">邮箱修改确认</h1>
        {status === "loading" ? (
          <LoadingState label={message} />
        ) : (
          <p
            className={`text-sm rounded px-3 py-2 ${
              status === "success"
                ? "text-green-700 bg-green-50 border border-green-200"
                : "text-red-600 bg-red-50 border border-red-200"
            }`}
          >
            {message}
          </p>
        )}
        <div className="flex justify-center">
          <BackLink href="/settings" label="返回个人设置" />
        </div>
      </div>
    </main>
  );
}
