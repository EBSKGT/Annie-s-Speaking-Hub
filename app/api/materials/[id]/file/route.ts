import { NextResponse } from "next/server";
import { requireApiRoles } from "@/lib/api-auth";
import { getMaterialFileInfo, isUuid } from "@/lib/materials";
import {
  createMaterialDownloadUrl,
  isStorageNotConfiguredError,
} from "@/lib/supabase/storage";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireApiRoles(["teacher", "admin"]);
  if ("response" in guard) return guard.response;

  const { id } = await params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: "材料 ID 不正确" }, { status: 400 });
  }

  try {
    const info = await getMaterialFileInfo(id);
    if (!info) {
      return NextResponse.json({ error: "材料不存在" }, { status: 404 });
    }
    if (info.storage_bucket !== "materials") {
      return NextResponse.json({ error: "存储桶配置不正确" }, { status: 500 });
    }

    const signedUrl = await createMaterialDownloadUrl(info.storage_path);
    return NextResponse.redirect(signedUrl);
  } catch (err) {
    if (isStorageNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[materials file]", err);
    return NextResponse.json(
      { error: "获取原文件失败，请稍后再试" },
      { status: 500 },
    );
  }
}
