import { NextResponse } from "next/server";
import { requireApiRoles } from "@/lib/api-auth";
import { isDbNotConfiguredError } from "@/lib/db";
import { validateMaterialSeason } from "@/lib/material-rules";
import {
  deleteMaterialById,
  getMaterialById,
  getMaterialForDelete,
  isUuid,
  listChildMaterialsForDelete,
  updateMaterialSeasonById,
} from "@/lib/materials";
import {
  isStorageNotConfiguredError,
  removeStorageObjects,
} from "@/lib/supabase/storage";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireApiRoles(["teacher", "admin"]);
  if ("response" in guard) return guard.response;

  const { id } = await params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: "材料 ID 不正确" }, { status: 400 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "请求格式不正确" }, { status: 400 });
  }

  const seasonError = validateMaterialSeason({
    year: body.year,
    quarter: body.quarter,
  });
  if (seasonError) {
    return NextResponse.json({ error: seasonError }, { status: 400 });
  }

  try {
    const existing = await getMaterialById(id);
    if (!existing) {
      return NextResponse.json({ error: "材料不存在" }, { status: 404 });
    }
    if (!existing.is_original) {
      return NextResponse.json(
        { error: "拆分件的季度跟随原文件，请在原文件上修改" },
        { status: 400 },
      );
    }

    const material = await updateMaterialSeasonById({
      id,
      year: Number(body.year),
      quarter: Number(body.quarter),
    });
    if (!material) {
      return NextResponse.json({ error: "材料不存在" }, { status: 404 });
    }
    return NextResponse.json({ material });
  } catch (err) {
    if (isDbNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[materials PATCH]", err);
    return NextResponse.json(
      { error: "修改季度失败，请稍后再试" },
      { status: 500 },
    );
  }
}

export async function DELETE(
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
    const target = await getMaterialForDelete(id);
    if (!target) {
      return NextResponse.json({ error: "材料不存在" }, { status: 404 });
    }

    let targets = [target];
    if (target.is_original) {
      const children = await listChildMaterialsForDelete(target.id);
      targets = [...targets, ...children];
    }

    const storageObjects = targets
      .filter((item) => Boolean(item.storage_path))
      .map((item) => ({
        bucket: item.storage_bucket,
        path: item.storage_path,
      }));

    // 先清理 Storage，失败则不删数据库记录，便于重试
    await removeStorageObjects(storageObjects);

    const deleted = await deleteMaterialById(target.id);
    if (!deleted) {
      return NextResponse.json({ error: "材料不存在" }, { status: 404 });
    }

    return NextResponse.json({
      ok: true,
      deletedIds: targets.map((item) => item.id),
      storageRemoved: storageObjects.length,
    });
  } catch (err) {
    if (isStorageNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    if (isDbNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[materials DELETE]", err);
    return NextResponse.json(
      { error: "删除失败，请稍后再试" },
      { status: 500 },
    );
  }
}
