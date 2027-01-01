import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import LogoutButton from "@/components/logout-button";
import MaterialWorkbench from "@/components/teacher/material-workbench";
import { requireRole } from "@/lib/auth";
import { getMaterialDetail, listChildMaterials } from "@/lib/materials";

export default function TeacherMaterialDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <main className="min-h-screen p-8 bg-slate-50 text-slate-900">
      <Suspense fallback={<p className="text-slate-500">正在加载材料详情…</p>}>
        <MaterialDetailView params={params} />
      </Suspense>
    </main>
  );
}

async function MaterialDetailView({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireRole(["teacher", "admin"]);
  const { id } = await params;
  const material = await getMaterialDetail(id);
  if (!material) {
    notFound();
  }
  const children = await listChildMaterials(id);

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-sm text-slate-500 mb-1">
            <Link href="/teacher" className="hover:underline">
              老师端
            </Link>
            <span>/</span>
            <Link href="/teacher/materials" className="hover:underline">
              材料池
            </Link>
            <span>/</span>
            <span>解析与发布</span>
          </div>
          <h1 className="text-2xl font-bold">{material.title}</h1>
          <p className="text-sm text-slate-500">
            AI 解析原文件为统一 JSON，教师核对并编辑后确认发布到题库；确认前不会进入学生题库。
          </p>
        </div>
        <LogoutButton />
      </div>

      <MaterialWorkbench material={material} initialChildren={children} />
    </div>
  );
}
