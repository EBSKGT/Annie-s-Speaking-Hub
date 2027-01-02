"use client";

import { LoadingState } from "@/components/loading-state";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import UserMenu from "@/components/user-menu";
import { BackLink } from "@/components/nav-link";
import MaterialWorkbench from "@/components/teacher/material-workbench";
import { apiFetch } from "@/lib/api-client";
import { RequireAuth } from "@/lib/auth-client";
import type { MaterialDetail, MaterialRow } from "@/lib/material-types";

function MaterialDetailLoader({ id }: { id: string }) {
  const [material, setMaterial] = useState<MaterialDetail | null>(null);
  const [children, setChildren] = useState<MaterialRow[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    apiFetch(`/api/materials/${id}`, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error ?? "加载材料详情失败，请稍后再试");
        }
        if (active) {
          setMaterial((data.material as MaterialDetail) ?? null);
          setChildren(Array.isArray(data.children) ? data.children : []);
        }
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : "加载材料详情失败，请稍后再试",
          );
        }
      });
    return () => {
      active = false;
    };
  }, [id]);

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <BackLink href="/teacher/materials" label="返回材料池" />
          <h1 className="text-2xl font-bold">
            {material ? material.title : "解析与发布"}
          </h1>
        </div>
        <UserMenu />
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 space-y-2">
          <p>{error}</p>
          <BackLink href="/teacher/materials" label="返回材料池" />
        </div>
      )}
      {!error && !material && (
        <LoadingState label="正在加载材料详情…" />
      )}
      {material && (
        <MaterialWorkbench material={material} initialChildren={children} />
      )}
    </div>
  );
}

function MaterialDetailView() {
  const searchParams = useSearchParams();
  const id = searchParams.get("id") ?? "";

  if (!id) {
    return (
      <div className="mx-auto max-w-xl space-y-3 rounded-xl border border-slate-200 bg-white p-6 text-center">
        <p className="text-sm text-slate-700">材料不存在或无权访问</p>
        <div className="flex justify-center">
          <BackLink href="/teacher/materials" label="返回材料池" />
        </div>
      </div>
    );
  }

  return <MaterialDetailLoader key={id} id={id} />;
}

export default function TeacherMaterialDetailPage() {
  return (
    <main className="min-h-screen p-8 bg-slate-50 text-slate-900">
      <RequireAuth roles={["teacher", "admin"]}>
        {() => (
          <Suspense fallback={<LoadingState label="正在加载材料详情…" />}>
            <MaterialDetailView />
          </Suspense>
        )}
      </RequireAuth>
    </main>
  );
}
