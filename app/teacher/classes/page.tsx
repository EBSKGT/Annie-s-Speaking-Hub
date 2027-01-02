"use client";

import { LoadingState } from "@/components/loading-state";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import UserMenu from "@/components/user-menu";
import { BackLink, EnterChevron } from "@/components/nav-link";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { RequireAuth } from "@/lib/auth-client";
import type { ClassSummary } from "@/lib/classes-types";

export default function TeacherClassesPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-900 sm:p-8">
      <RequireAuth roles={["teacher", "admin"]}>
        {() => <TeacherClasses />}
      </RequireAuth>
    </main>
  );
}

function TeacherClasses() {
  const router = useRouter();
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    apiFetch("/api/classes", { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error ?? "加载班级失败");
        if (active) {
          setClasses((data.classes as ClassSummary[]) ?? []);
          setError("");
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "加载班级失败");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  async function handleCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setCreateError("");
    if (!name.trim()) {
      setCreateError("请填写班级名称");
      return;
    }
    setCreating(true);
    try {
      const res = await apiFetch("/api/classes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.class?.id) {
        setCreateError(data.error ?? "创建班级失败，请稍后重试");
        return;
      }
      router.push(`/teacher/classes/detail/?id=${data.class.id}`);
    } catch (err) {
      setCreateError(errorMessage(err, "创建班级失败，请稍后重试"));
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <BackLink href="/teacher" label="返回教师端" />
          <h1 className="text-xl font-bold">班级与作业</h1>
        </div>
        <UserMenu />
      </div>

      <form
        onSubmit={(e) => void handleCreate(e)}
        className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
      >
        <h2 className="text-sm font-semibold text-slate-800">创建班级</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="班级名称"
            maxLength={50}
            className="rounded border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="班级说明（选填）"
            maxLength={200}
            className="rounded border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        {createError && (
          <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {createError}
          </p>
        )}
        <button
          type="submit"
          disabled={creating}
          className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60"
        >
          {creating ? "创建中…" : "创建班级"}
        </button>
      </form>

      {loading && <LoadingState label="正在加载班级列表…" />}
      {!loading && error && (
        <div className="space-y-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => {
              setError("");
              setLoading(true);
              setReloadKey((v) => v + 1);
            }}
            className="rounded border border-red-300 bg-white px-3 py-1"
          >
            重试
          </button>
        </div>
      )}
      {!loading && !error && classes.length === 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          还没有班级
        </div>
      )}
      {!loading && !error && classes.length > 0 && (
        <div className="space-y-3">
          {classes.map((item) => (
            <Link
              key={item.id}
              href={`/teacher/classes/detail/?id=${item.id}`}
              className="flex items-center gap-4 rounded-xl border border-slate-200 bg-white p-4 transition hover:border-blue-300"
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
                  班级码 {item.join_code} · {item.member_count} 名学生 ·{" "}
                  {item.assignment_count} 份作业
                </div>
              </div>
              <EnterChevron />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
