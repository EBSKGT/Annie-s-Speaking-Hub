import { NextResponse } from "next/server";
import { requireApiRoles } from "@/lib/api-auth";
import { isDbNotConfiguredError } from "@/lib/db";
import {
  DEFAULT_MATERIAL_CATEGORY,
  getFileExtension,
  getMaterialMimeType,
  isMaterialCategory,
  validateMaterialFile,
} from "@/lib/material-rules";
import { createMaterialRecord, listMaterials } from "@/lib/materials";
import {
  MATERIALS_BUCKET,
  isStorageNotConfiguredError,
  materialObjectExists,
  removeMaterialObject,
} from "@/lib/supabase/storage";

export async function GET() {
  const guard = await requireApiRoles(["teacher", "admin"]);
  if ("response" in guard) return guard.response;

  try {
    const materials = await listMaterials();
    return NextResponse.json({ materials });
  } catch (err) {
    if (isDbNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[materials GET]", err);
    return NextResponse.json(
      { error: "服务器出错了，请稍后再试" },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  const guard = await requireApiRoles(["teacher", "admin"]);
  if ("response" in guard) return guard.response;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "请求格式不正确" }, { status: 400 });
  }

  const originalFilename =
    typeof body.originalFilename === "string"
      ? body.originalFilename.trim()
      : "";
  const size = typeof body.size === "number" ? body.size : Number(body.size);
  const storagePath =
    typeof body.storagePath === "string" ? body.storagePath.trim() : "";
  const rawTitle = typeof body.title === "string" ? body.title.trim() : "";
  const category = body.category ?? DEFAULT_MATERIAL_CATEGORY;

  if (/[\\/]/.test(originalFilename)) {
    return NextResponse.json({ error: "文件名不正确" }, { status: 400 });
  }
  const fileError = validateMaterialFile({
    filename: originalFilename,
    size,
  });
  if (fileError) {
    return NextResponse.json({ error: fileError }, { status: 400 });
  }
  if (!isMaterialCategory(category)) {
    return NextResponse.json(
      { error: "材料分类暂不支持" },
      { status: 400 },
    );
  }
  if (rawTitle.length > 200) {
    return NextResponse.json(
      { error: "标题不能超过 200 个字" },
      { status: 400 },
    );
  }

  const ext = getFileExtension(originalFilename);
  const expectedPathRe = new RegExp(
    `^${guard.user.id}/[0-9a-f-]{36}\\.${ext}$`,
    "i",
  );
  if (!expectedPathRe.test(storagePath)) {
    return NextResponse.json({ error: "存储路径不正确" }, { status: 400 });
  }

  const title =
    rawTitle || originalFilename.replace(/\.[^.]+$/, "") || originalFilename;

  try {
    const exists = await materialObjectExists(storagePath);
    if (!exists) {
      return NextResponse.json(
        { error: "文件尚未上传成功，请重试" },
        { status: 400 },
      );
    }

    let material;
    try {
      material = await createMaterialRecord({
        title,
        category,
        originalFilename,
        storageBucket: MATERIALS_BUCKET,
        storagePath,
        mimeType: getMaterialMimeType(originalFilename),
        fileSize: size,
        uploadedBy: guard.user.id,
        uploaderName: guard.user.display_name,
      });
    } catch (err) {
      await removeMaterialObject(storagePath).catch(() => {});
      throw err;
    }

    return NextResponse.json({ material }, { status: 201 });
  } catch (err) {
    if (isStorageNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    if (isDbNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[materials POST]", err);
    return NextResponse.json(
      { error: "保存材料失败，请稍后再试" },
      { status: 500 },
    );
  }
}
