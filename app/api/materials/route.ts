import { NextResponse } from "next/server";
import { requireApiRoles } from "@/lib/api-auth";
import { isDbNotConfiguredError } from "@/lib/db";
import {
  getFileExtension,
  getMaterialMimeType,
  validateMaterialFile,
  validateMaterialMetadata,
  type MaterialOrigin,
  type MaterialPart,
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

  const metadataError = validateMaterialMetadata({
    title: body.title,
    part: body.part,
    year: body.year,
    quarter: body.quarter,
    origin: body.origin,
    has_questions: body.has_questions,
    has_corpus: body.has_corpus,
    has_handout: body.has_handout,
  });
  if (metadataError) {
    return NextResponse.json({ error: metadataError }, { status: 400 });
  }

  const title = (body.title as string).trim();
  const part = body.part as MaterialPart;
  const year = Number(body.year);
  const quarter = Number(body.quarter);
  const origin = body.origin as MaterialOrigin;
  const hasQuestions = body.has_questions as boolean;
  const hasCorpus = body.has_corpus as boolean;
  const hasHandout = body.has_handout as boolean;

  const ext = getFileExtension(originalFilename);
  const expectedPathRe = new RegExp(
    `^${guard.user.id}/[0-9a-f-]{36}\\.${ext}$`,
    "i",
  );
  if (!expectedPathRe.test(storagePath)) {
    return NextResponse.json({ error: "存储路径不正确" }, { status: 400 });
  }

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
        category: `p${part}_bank`,
        part,
        year,
        quarter,
        hasQuestions,
        hasCorpus,
        hasHandout,
        uploader: guard.user.display_name,
        origin,
        originalFilename,
        storageBucket: MATERIALS_BUCKET,
        storagePath,
        mimeType: getMaterialMimeType(originalFilename),
        fileSize: size,
        uploadedBy: guard.user.id,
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
