import { Suspense } from "react";
import Link from "next/link";
import LogoutButton from "@/components/logout-button";
import MaterialsManager from "@/components/teacher/materials-manager";
import { requireRole } from "@/lib/auth";
import { listMaterials } from "@/lib/materials";
import { getCurrentSeason } from "@/lib/practice/data";

export default function TeacherMaterialsPage() {
  return (
    <main className="min-h-screen p-8 bg-slate-50 text-slate-900">
      <Suspense fallback={<p className="text-slate-500">正在确认登录状态…</p>}>
        <MaterialsHome />
      </Suspense>
    </main>
  );
}

async function MaterialsHome() {
  await requireRole(["teacher", "admin"]);
  const [materials, currentSeason] = await Promise.all([
    listMaterials(),
    getCurrentSeason(),
  ]);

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

      <MaterialsManager
        initialMaterials={materials}
        currentSeason={currentSeason}
      />
    </div>
  );
}
