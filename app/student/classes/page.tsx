"use client";

import { LoadingState } from "@/components/loading-state";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import UserMenu from "@/components/user-menu";
import { BackLink } from "@/components/nav-link";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { RequireAuth } from "@/lib/auth-client";
import type { StudentClassItem } from "@/lib/classes-types";

export default function StudentClassesPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-900 sm:p-8">
      <RequireAuth roles={["student", "teacher", "admin"]}>
        {() => <StudentClasses />}
      </RequireAuth>
    </main>
  );
}

function StudentClasses() {
  const [classes, setClasses] = useState<StudentClassItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [code, setCode] = useState("");
  const [joinPending, setJoinPending] = useState(false);
  const [joinMessage, setJoinMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  async function loadClasses() {
    try {
      const res = await apiFetch("/api/student/classes", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "加载班级失败");
      setClasses((data.classes as StudentClassItem[]) ?? []);
      setLoadError("");
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "加载班级失败");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadClasses();
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function handleJoin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setJoinMessage(null);
    if (!code.trim()) {
      setJoinMessage({ tone: "error", text: "请输入班级码" });
      return;
    }
    setJoinPending(true);
    try {
      const res = await apiFetch("/api/classes/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: code.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setJoinMessage({
          tone: "error",
          text: data.error ?? "加入班级失败，请检查班级码",
        });
        return;
      }
      setJoinMessage({
        tone: "success",
        text: data.already_joined ? "你已在该班级中" : "已加入班级",
      });
      setCode("");
      await loadClasses();
    } catch (err) {
      setJoinMessage({
        tone: "error",
        text: errorMessage(err, "加入班级失败，请稍后重试"),
      });
    } finally {
      setJoinPending(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <BackLink href="/student" label="返回学生端" />
          <h1 className="text-xl font-bold">我的班级</h1>
        </div>
        <UserMenu />
      </div>

      <form
        onSubmit={(e) => void handleJoin(e)}
        className="space-y-2 rounded-xl border border-slate-200 bg-white p-4"
      >
        <label className="block text-sm font-medium text-slate-700">
          输入班级码加入班级
        </label>
        <div className="flex gap-2">
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="班级码"
            maxLength={16}
            className="flex-1 rounded border border-slate-300 px-3 py-2 text-sm tracking-widest"
          />
          <button
            type="submit"
            disabled={joinPending}
            className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {joinPending ? "加入中…" : "加入"}
          </button>
        </div>
        {joinMessage && (
          <p
            className={`rounded border px-3 py-2 text-sm ${
              joinMessage.tone === "success"
                ? "border-green-200 bg-green-50 text-green-700"
                : "border-red-200 bg-red-50 text-red-700"
            }`}
          >
            {joinMessage.text}
          </p>
        )}
      </form>

      {loading && <LoadingState label="正在加载班级…" />}
      {!loading && loadError && (
        <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {loadError}
        </p>
      )}
      {!loading && !loadError && classes.length === 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          还没有加入班级
        </div>
      )}
      {!loading && classes.length > 0 && (
        <div className="space-y-3">
          {classes.map((item) => (
            <div
              key={item.id}
              className="flex items-center gap-4 rounded-xl border border-slate-200 bg-white p-4"
            >
              {item.avatar_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={item.avatar_url}
                  alt={item.name}
                  className="h-12 w-12 rounded-full border border-slate-200 object-cover"
                />
              ) : (
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-base font-semibold text-blue-600">
                  {item.name.slice(0, 1)}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <div className="font-medium text-slate-900">{item.name}</div>
                <div className="text-xs text-slate-500">
                  {item.teacher_name ? `${item.teacher_name} · ` : ""}
                  {item.assignment_count} 份作业
                </div>
              </div>
              <Link
                href={`/records/homework/?class_id=${item.id}`}
                className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
              >
                查看作业
              </Link>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
