"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import LogoutButton from "@/components/logout-button";
import MaterialsManager, {
  type SeasonValue,
} from "@/components/teacher/materials-manager";
import { apiFetch } from "@/lib/api-client";
import { RequireAuth } from "@/lib/auth-client";
import type { MaterialRow } from "@/lib/material-types";

function fallbackSeason(): SeasonValue {
  const now = new Date();
  const month = now.getUTCMonth() + 1;
  return {
    year: now.getUTCFullYear(),
    quarter: month <= 4 ? 1 : month <= 8 ? 2 : 3,
  };
}

function normalizeSeason(value: unknown): SeasonValue {
  if (value && typeof value === "object") {
    const record = value as { year?: unknown; quarter?: unknown };
    const year = Number(record.year);
    const quarter = Number(record.quarter);
    if (
      Number.isInteger(year) &&
      (quarter === 1 || quarter === 2 || quarter === 3)
    ) {
      return { year, quarter };
    }
  }
  return fallbackSeason();
}

function MaterialsHome() {
  const [materials, setMaterials] = useState<MaterialRow[] | null>(null);
  const [currentSeason, setCurrentSeason] = useState<SeasonValue>(fallbackSeason);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    apiFetch("/api/materials", { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error ?? "加载材料列表失败，请稍后重试");
        }
        if (active) {
          setMaterials(Array.isArray(data.materials) ? data.materials : []);
          setCurrentSeason(normalizeSeason(data.currentSeason));
        }
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "加载材料列表失败，请稍后重试",
          );
        }
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-sm text-slate-500 mb-1">
            <Link href="/teacher" className="hover:underline">
              老师端
            </Link>
            <span>/</span>
            <span>材料池</span>
          </div>
          <h1 className="text-2xl font-bold">材料池 · P1 题库</h1>
          <p className="text-sm text-slate-500">
            集中存放题目原始文件，支持批量上传并按文件标注题型与内容标签；后续可对单个文件执行解析与拆分。
          </p>
        </div>
        <LogoutButton />
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 space-y-2">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => {
              setError("");
              setReloadKey((value) => value + 1);
            }}
            className="rounded border border-red-300 bg-white px-3 py-1 text-red-700 hover:bg-red-50"
          >
            重试
          </button>
        </div>
      )}
      {!error && materials === null && (
        <p className="text-slate-500">正在加载材料列表…</p>
      )}
      {materials !== null && (
        <MaterialsManager
          initialMaterials={materials}
          currentSeason={currentSeason}
        />
      )}
    </div>
  );
}

export default function TeacherMaterialsPage() {
  return (
    <main className="min-h-screen p-8 bg-slate-50 text-slate-900">
      <RequireAuth roles={["teacher", "admin"]}>
        {() => <MaterialsHome />}
      </RequireAuth>
    </main>
  );
}
