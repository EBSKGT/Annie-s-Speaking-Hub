import { randomUUID } from "node:crypto";
import { defineFunction, json, fail, type Handler } from "../_shared/http.ts";
import { isDbNotConfiguredError } from "../_shared/db.ts";
import {
  getFileExtension,
  getMaterialMimeType,
  validateMaterialFile,
  validateMaterialMetadata,
  validateMaterialSeason,
  type MaterialOrigin,
  type MaterialPart,
} from "../_shared/material-rules.ts";
import {
  createMaterialRecord,
  deleteMaterialById,
  getMaterialById,
  getMaterialDetail,
  getMaterialFileInfo,
  getMaterialForDelete,
  isUuid,
  listChildMaterials,
  listChildMaterialsForDelete,
  listMaterials,
  updateMaterialSeasonById,
} from "../_shared/materials.ts";
import { getCurrentSeason } from "../_shared/practice/data.ts";
import {
  MATERIALS_BUCKET,
  createMaterialDownloadUrl,
  createMaterialUploadTarget,
  isStorageNotConfiguredError,
  materialObjectExists,
  removeMaterialObject,
  removeStorageObjects,
} from "../_shared/supabase/storage.ts";

const handlers: Record<string, Handler> = {
  list: async (_payload, ctx) => {
    await ctx.authorize(["teacher", "admin"]);
    try {
      const [materials, currentSeason] = await Promise.all([
        listMaterials(),
        getCurrentSeason(),
      ]);
      return json({ materials, currentSeason });
    } catch (err) {
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[materials GET]", err);
      return fail("服务器出错了，请稍后再试", 500);
    }
  },

  create: async (payload, ctx) => {
    const user = await ctx.authorize(["teacher", "admin"]);
    const body = payload.body;

    const originalFilename =
      typeof body.originalFilename === "string"
        ? body.originalFilename.trim()
        : "";
    const size = typeof body.size === "number" ? body.size : Number(body.size);
    const storagePath =
      typeof body.storagePath === "string" ? body.storagePath.trim() : "";

    if (/[\\/]/.test(originalFilename)) {
      return fail("文件名不正确", 400);
    }
    const fileError = validateMaterialFile({
      filename: originalFilename,
      size,
    });
    if (fileError) {
      return fail(fileError, 400);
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
      return fail(metadataError, 400);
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
      `^${user.id}/[0-9a-f-]{36}\\.${ext}$`,
      "i",
    );
    if (!expectedPathRe.test(storagePath)) {
      return fail("存储路径不正确", 400);
    }

    try {
      const exists = await materialObjectExists(storagePath);
      if (!exists) {
        return fail("文件尚未上传成功，请重试", 400);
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
          uploader: user.display_name,
          origin,
          originalFilename,
          storageBucket: MATERIALS_BUCKET,
          storagePath,
          mimeType: getMaterialMimeType(originalFilename),
          fileSize: size,
          uploadedBy: user.id,
        });
      } catch (err) {
        await removeMaterialObject(storagePath).catch(() => {});
        throw err;
      }

      return json({ material }, 201);
    } catch (err) {
      if (isStorageNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[materials POST]", err);
      return fail("保存材料失败，请稍后再试", 500);
    }
  },

  upload_url: async (payload, ctx) => {
    const user = await ctx.authorize(["teacher", "admin"]);
    const body = payload.body;

    const filename =
      typeof body.filename === "string" ? body.filename.trim() : "";
    const size = typeof body.size === "number" ? body.size : Number(body.size);

    const fileError = validateMaterialFile({ filename, size });
    if (fileError) {
      return fail(fileError, 400);
    }

    const ext = getFileExtension(filename);
    const storagePath = `${user.id}/${randomUUID()}.${ext}`;

    try {
      const target = await createMaterialUploadTarget(storagePath);
      return json({
        storagePath: target.path,
        signedUrl: target.signedUrl,
        token: target.token,
      });
    } catch (err) {
      if (isStorageNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[materials/upload-url]", err);
      return fail("生成上传地址失败，请稍后再试", 500);
    }
  },

  update_season: async (payload, ctx) => {
    await ctx.authorize(["teacher", "admin"]);
    const id = payload.params.id;
    if (!isUuid(id)) {
      return fail("材料 ID 不正确", 400);
    }

    const body = payload.body;
    const seasonError = validateMaterialSeason({
      year: body.year,
      quarter: body.quarter,
    });
    if (seasonError) {
      return fail(seasonError, 400);
    }

    try {
      const existing = await getMaterialById(id);
      if (!existing) {
        return fail("材料不存在", 404);
      }
      if (!existing.is_original) {
        return fail("拆分件的季度跟随原文件，请在原文件上修改", 400);
      }

      const material = await updateMaterialSeasonById({
        id,
        year: Number(body.year),
        quarter: Number(body.quarter),
      });
      if (!material) {
        return fail("材料不存在", 404);
      }
      return json({ material });
    } catch (err) {
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[materials PATCH]", err);
      return fail("修改季度失败，请稍后再试", 500);
    }
  },

  delete: async (payload, ctx) => {
    await ctx.authorize(["teacher", "admin"]);
    const id = payload.params.id;
    if (!isUuid(id)) {
      return fail("材料 ID 不正确", 400);
    }

    try {
      const target = await getMaterialForDelete(id);
      if (!target) {
        return fail("材料不存在", 404);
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
        return fail("材料不存在", 404);
      }

      return json({
        ok: true,
        deletedIds: targets.map((item) => item.id),
        storageRemoved: storageObjects.length,
      });
    } catch (err) {
      if (isStorageNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[materials DELETE]", err);
      return fail("删除失败，请稍后再试", 500);
    }
  },

  detail: async (payload, ctx) => {
    await ctx.authorize(["teacher", "admin"]);
    const id = payload.params.id;
    if (!isUuid(id)) {
      return fail("材料 ID 不正确", 400);
    }
    try {
      const material = await getMaterialDetail(id);
      if (!material) {
        return fail("材料不存在", 404);
      }
      const children = await listChildMaterials(id);
      return json({ material, children });
    } catch (err) {
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[materials detail]", err);
      return fail("加载材料详情失败，请稍后再试", 500);
    }
  },

  file: async (payload, ctx) => {
    await ctx.authorize(["teacher", "admin"]);
    const id = payload.params.id;
    if (!isUuid(id)) {
      return fail("材料 ID 不正确", 400);
    }

    try {
      const info = await getMaterialFileInfo(id);
      if (!info) {
        return fail("材料不存在", 404);
      }
      if (info.storage_bucket !== "materials") {
        return fail("存储桶配置不正确", 500);
      }

      const signedUrl = await createMaterialDownloadUrl(info.storage_path);
      return json({ url: signedUrl });
    } catch (err) {
      if (isStorageNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[materials file]", err);
      return fail("获取原文件失败，请稍后再试", 500);
    }
  },
};

Deno.serve(defineFunction(handlers, "materials"));
