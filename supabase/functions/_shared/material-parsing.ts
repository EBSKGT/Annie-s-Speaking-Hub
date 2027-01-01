import { getAiConfigStatus } from "./ai/config.ts";
import { aiParseMaterialText } from "./ai/parse-material.ts";
import { getDb } from "./db.ts";
import { getMaterialContentTypeLabel, type MaterialContentType } from "./material-rules.ts";
import { extractMaterialText } from "./materials-extract.ts";
import { getMaterialDetail } from "./materials.ts";
import {
  buildCorpusSplit,
  buildHandoutSplit,
  buildQuestionSplit,
  hasCorpusContent,
  hasHandoutContent,
  hasQuestionContent,
  type ParseDraft,
} from "./parse-types.ts";
import {
  MATERIALS_BUCKET,
  downloadMaterialObject,
  removeMaterialObject,
  uploadMaterialJsonObject,
} from "./supabase/storage.ts";

export class MaterialParseError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "MaterialParseError";
    this.status = status;
  }
}

export type MaterialParseResult = {
  material_id: string;
  parse_status: "parsed";
  split_status: "done";
  draft: ParseDraft;
  split_files: { content_type: MaterialContentType; path: string; size: number }[];
};

type ChildRow = {
  id: string;
  content_type: string | null;
  storage_path: string;
};

/**
 * 解析原文件：下载 → 提取文字 → AI 统一 JSON → 上传拆分件 JSON → 更新材料状态。
 * 任何一步失败都会把 parse_status 标记为 failed 并保存清晰错误信息。
 */
export async function parseMaterialForUser(input: {
  materialId: string;
  actorId: number;
}): Promise<MaterialParseResult> {
  const material = await getMaterialDetail(input.materialId);
  if (!material) throw new MaterialParseError("材料不存在", 404);
  if (!material.is_original) {
    throw new MaterialParseError("拆分件不需要再次解析，请对原文件执行解析", 400);
  }

  // 未配置 AI 时不改变解析状态，直接返回清晰提示
  const { config, error: configError } = getAiConfigStatus();
  if (!config) {
    throw new MaterialParseError(configError ?? "AI 服务未配置", 503);
  }

  const db = await getDb();

  // 原子抢占解析锁，避免重复点击并发解析同一文件
  const claimed = await db<{ id: string }[]>`
    UPDATE materials
    SET parse_status = 'parsing', parse_error = NULL, updated_at = now()
    WHERE id = ${material.id} AND is_original = true AND parse_status <> 'parsing'
    RETURNING id
  `;
  if (!claimed[0]) {
    throw new MaterialParseError("该文件正在解析中，请稍候再试", 409);
  }

  let splitStarted = false;

  try {
    let fileData: ArrayBuffer;
    try {
      fileData = await downloadMaterialObject(material.storage_path);
    } catch (err) {
      throw new MaterialParseError(
        `读取原文件失败：请确认文件仍在存储中后重试（${
          err instanceof Error ? err.message : "存储服务异常"
        }）`,
        502,
      );
    }
    const text = await extractMaterialText({
      data: fileData,
      filename: material.original_filename,
    });

    const draft = await aiParseMaterialText({
      title: material.title,
      part: material.part,
      year: material.year,
      quarter: material.quarter,
      filename: material.original_filename,
      text,
    });

    // 按内容类型生成拆分件（只生成有内容的类型）
    const splitPayloads: {
      contentType: MaterialContentType;
      path: string;
      size: number;
    }[] = [];
    const uploadSplit = async (
      contentType: MaterialContentType,
      payload: unknown,
    ) => {
      const path = `split/${material.id}/${contentType}.json`;
      const json = JSON.stringify(payload, null, 2);
      let size: number;
      try {
        const uploaded = await uploadMaterialJsonObject(path, json);
        size = uploaded.size;
      } catch (err) {
        throw new MaterialParseError(
          `保存拆分件到存储失败：${
            err instanceof Error ? err.message : "存储服务异常"
          }`,
          502,
        );
      }
      splitPayloads.push({ contentType, path, size });
    };

    const items: MaterialContentType[] = [];
    if (hasQuestionContent(draft)) items.push("question");
    if (hasCorpusContent(draft)) items.push("corpus");
    if (hasHandoutContent(draft)) items.push("handout");

    if (items.length === 0) {
      throw new MaterialParseError(
        "AI 未能从材料中提取到题目、语料或讲义，请检查材料内容或更换模型后重试",
        422,
      );
    }

    splitStarted = true;
    for (const contentType of items) {
      if (contentType === "question") {
        await uploadSplit("question", buildQuestionSplit(draft));
      } else if (contentType === "corpus") {
        await uploadSplit("corpus", buildCorpusSplit(draft));
      } else {
        await uploadSplit("handout", buildHandoutSplit(draft));
      }
    }

    const existingChildren = await db<ChildRow[]>`
      SELECT id, content_type, storage_path
      FROM materials
      WHERE parent_id = ${material.id}
    `;
    const presentTypes = new Set<string>(items);
    const staleChildren = existingChildren.filter(
      (child) => child.content_type && !presentTypes.has(child.content_type),
    );

    await db.begin(async (tx) => {
      // 必须先把原文件标记为 parsed（触发器要求），再创建/更新拆分件
      await tx`
        UPDATE materials
        SET parsed_data = ${tx.json(draft)},
            parse_status = 'parsed',
            parse_error = NULL,
            parsed_at = now(),
            parsed_by = ${input.actorId},
            split_status = 'processing',
            split_error = NULL,
            updated_at = now()
        WHERE id = ${material.id}
      `;

      for (const item of splitPayloads) {
        const existing = existingChildren.find(
          (child) => child.content_type === item.contentType,
        );
        const label = getMaterialContentTypeLabel(item.contentType);
        const childTitle = `${material.title} · ${label}`;
        const filename = `${item.contentType}.json`;

        if (existing) {
          await tx`
            UPDATE materials
            SET title = ${childTitle},
                category = ${material.category},
                part = ${material.part},
                year = ${material.year},
                quarter = ${material.quarter},
                has_questions = ${item.contentType === "question"},
                has_corpus = ${item.contentType === "corpus"},
                has_handout = ${item.contentType === "handout"},
                original_filename = ${filename},
                storage_bucket = ${MATERIALS_BUCKET},
                storage_path = ${item.path},
                mime_type = 'application/json',
                file_size = ${item.size},
                parse_status = 'parsed',
                parse_error = NULL,
                updated_at = now()
            WHERE id = ${existing.id}
          `;
        } else {
          await tx`
            INSERT INTO materials (
              title, category, part, year, quarter, has_questions, has_corpus,
              has_handout, source, uploader, origin, is_original, parent_id,
              content_type, original_filename, storage_bucket, storage_path,
              mime_type, file_size, uploaded_by, parse_status
            )
            VALUES (
              ${childTitle}, ${material.category}, ${material.part},
              ${material.year}, ${material.quarter},
              ${item.contentType === "question"}, ${item.contentType === "corpus"},
              ${item.contentType === "handout"}, 'ai_generated', 'AI', 'ai',
              false, ${material.id}, ${item.contentType}, ${filename},
              ${MATERIALS_BUCKET}, ${item.path}, 'application/json', ${item.size},
              ${input.actorId}, 'parsed'
            )
          `;
        }
      }

      for (const stale of staleChildren) {
        await tx`DELETE FROM materials WHERE id = ${stale.id}`;
      }

      await tx`
        UPDATE materials
        SET split_status = 'done', split_at = now(), split_error = NULL, updated_at = now()
        WHERE id = ${material.id}
      `;
    });

    // 数据库删除后清理不再存在的拆分件 Storage 对象
    for (const stale of staleChildren) {
      if (stale.storage_path) {
        await removeMaterialObject(stale.storage_path).catch(() => {});
      }
    }

    return {
      material_id: material.id,
      parse_status: "parsed",
      split_status: "done",
      draft,
      split_files: splitPayloads.map((item) => ({
        content_type: item.contentType,
        path: item.path,
        size: item.size,
      })),
    };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "解析失败，请稍后重试";
    const safeMessage = message.slice(0, 1000);
    if (splitStarted) {
      await db`
        UPDATE materials
        SET parse_status = 'failed',
            parse_error = ${safeMessage},
            split_status = 'failed',
            split_error = ${safeMessage},
            updated_at = now()
        WHERE id = ${material.id}
      `.catch(() => {});
    } else {
      await db`
        UPDATE materials
        SET parse_status = 'failed',
            parse_error = ${safeMessage},
            updated_at = now()
        WHERE id = ${material.id}
      `.catch(() => {});
    }
    throw err;
  }
}
