import "server-only";
import { getDb } from "./db";
import type {
  MaterialContentType,
  MaterialOrigin,
  MaterialPart,
} from "./material-rules";
import type {
  MaterialDetail,
  MaterialParseStatus,
  MaterialRow,
  MaterialSplitStatus,
} from "./material-types";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export type MaterialDbRow = {
  id: string;
  title: string;
  category: string;
  part: number;
  year: number;
  quarter: number;
  has_questions: boolean;
  has_corpus: boolean;
  has_handout: boolean;
  uploader: string;
  origin: string;
  is_original: boolean;
  parent_id: string | null;
  content_type: string | null;
  original_filename: string;
  mime_type: string | null;
  file_size: string | number | null;
  parse_status: MaterialParseStatus;
  parse_error: string | null;
  split_status: string;
  uploaded_by: number | null;
  created_at: Date | string;
};

function mapMaterialRow(row: MaterialDbRow): MaterialRow {
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    part: (row.part === 2 ? 2 : row.part === 3 ? 3 : 1) as MaterialPart,
    year: Number(row.year),
    quarter: Number(row.quarter),
    has_questions: row.has_questions,
    has_corpus: row.has_corpus,
    has_handout: row.has_handout,
    uploader: row.uploader,
    origin: (row.origin === "ai" ? "ai" : "human") as MaterialOrigin,
    is_original: row.is_original,
    parent_id: row.parent_id,
    content_type: (row.content_type === "question" ||
    row.content_type === "corpus" ||
    row.content_type === "handout"
      ? row.content_type
      : null) as MaterialContentType | null,
    original_filename: row.original_filename,
    mime_type: row.mime_type,
    file_size: row.file_size === null ? null : Number(row.file_size),
    parse_status: row.parse_status,
    parse_error: row.parse_error,
    split_status: row.split_status as MaterialSplitStatus,
    uploaded_by: row.uploaded_by,
    created_at:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at),
  };
}

export async function listMaterials(): Promise<MaterialRow[]> {
  const db = await getDb();
  const rows = await db<MaterialDbRow[]>`
    SELECT m.id, m.title, m.category, m.part, m.year, m.quarter, m.has_questions,
           m.has_corpus, m.has_handout, m.uploader, m.origin, m.is_original,
           m.parent_id, m.content_type, m.original_filename, m.mime_type,
           m.file_size, m.parse_status, m.parse_error, m.split_status,
           m.uploaded_by, m.created_at
    FROM materials m
    ORDER BY m.created_at DESC
  `;
  return rows.map(mapMaterialRow);
}

export async function getMaterialById(
  id: string,
): Promise<MaterialRow | null> {
  if (!isUuid(id)) return null;
  const db = await getDb();
  const rows = await db<MaterialDbRow[]>`
    SELECT id, title, category, part, year, quarter, has_questions, has_corpus,
           has_handout, uploader, origin, is_original, parent_id, content_type,
           original_filename, mime_type, file_size, parse_status, parse_error,
           split_status, uploaded_by, created_at
    FROM materials
    WHERE id = ${id}
    LIMIT 1
  `;
  return rows[0] ? mapMaterialRow(rows[0]) : null;
}

type MaterialDetailDbRow = MaterialDbRow & {
  storage_bucket: string;
  storage_path: string;
  parsed_data: unknown;
  parsed_at: Date | string | null;
  parsed_by: number | null;
  confirmed_at: Date | string | null;
  confirmed_by: number | null;
};

function toIsoOrNull(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

export async function getMaterialDetail(
  id: string,
): Promise<MaterialDetail | null> {
  if (!isUuid(id)) return null;
  const db = await getDb();
  const rows = await db<MaterialDetailDbRow[]>`
    SELECT id, title, category, part, year, quarter, has_questions, has_corpus,
           has_handout, uploader, origin, is_original, parent_id, content_type,
           original_filename, mime_type, file_size, parse_status, parse_error,
           split_status, uploaded_by, created_at, storage_bucket, storage_path,
           parsed_data, parsed_at, parsed_by, confirmed_at, confirmed_by
    FROM materials
    WHERE id = ${id}
    LIMIT 1
  `;
  const row = rows[0];
  if (!row) return null;
  return {
    ...mapMaterialRow(row),
    storage_bucket: row.storage_bucket,
    storage_path: row.storage_path,
    parsed_data: row.parsed_data ?? null,
    parsed_at: toIsoOrNull(row.parsed_at),
    parsed_by: row.parsed_by,
    confirmed_at: toIsoOrNull(row.confirmed_at),
    confirmed_by: row.confirmed_by,
  };
}

export async function listChildMaterials(
  parentId: string,
): Promise<MaterialRow[]> {
  if (!isUuid(parentId)) return [];
  const db = await getDb();
  const rows = await db<MaterialDbRow[]>`
    SELECT id, title, category, part, year, quarter, has_questions, has_corpus,
           has_handout, uploader, origin, is_original, parent_id, content_type,
           original_filename, mime_type, file_size, parse_status, parse_error,
           split_status, uploaded_by, created_at
    FROM materials
    WHERE parent_id = ${parentId}
    ORDER BY content_type ASC
  `;
  return rows.map(mapMaterialRow);
}

/** 修改材料季度；原文件会同步更新其拆分件 */
export async function updateMaterialSeasonById(input: {
  id: string;
  year: number;
  quarter: number;
}): Promise<MaterialRow | null> {
  if (!isUuid(input.id)) return null;
  const db = await getDb();
  return db.begin(async (tx) => {
    const rows = await tx<MaterialDbRow[]>`
      UPDATE materials
      SET year = ${input.year}, quarter = ${input.quarter}, updated_at = now()
      WHERE id = ${input.id}
      RETURNING id, title, category, part, year, quarter, has_questions,
                has_corpus, has_handout, uploader, origin, is_original,
                parent_id, content_type, original_filename, mime_type,
                file_size, parse_status, parse_error, split_status,
                uploaded_by, created_at
    `;
    const updated = rows[0];
    if (!updated) return null;
    if (updated.is_original) {
      await tx`
        UPDATE materials
        SET year = ${input.year}, quarter = ${input.quarter}, updated_at = now()
        WHERE parent_id = ${input.id}
      `;
    }
    return mapMaterialRow(updated);
  });
}

export async function createMaterialRecord(input: {
  title: string;
  category: string;
  part: MaterialPart;
  year: number;
  quarter: number;
  hasQuestions: boolean;
  hasCorpus: boolean;
  hasHandout: boolean;
  uploader: string;
  origin: MaterialOrigin;
  originalFilename: string;
  storageBucket: string;
  storagePath: string;
  mimeType: string | null;
  fileSize: number;
  uploadedBy: number;
}): Promise<MaterialRow> {
  const db = await getDb();
  const legacySource =
    input.origin === "ai" ? "ai_generated" : "teacher_upload";
  const rows = await db<MaterialDbRow[]>`
    INSERT INTO materials (
      title, category, part, year, quarter, has_questions, has_corpus, has_handout,
      source, uploader, origin, is_original, parent_id, content_type,
      original_filename, storage_bucket, storage_path, mime_type, file_size,
      uploaded_by
    )
    VALUES (
      ${input.title}, ${input.category}, ${input.part}, ${input.year}, ${input.quarter},
      ${input.hasQuestions}, ${input.hasCorpus}, ${input.hasHandout},
      ${legacySource}, ${input.uploader}, ${input.origin}, true, NULL, NULL,
      ${input.originalFilename}, ${input.storageBucket}, ${input.storagePath},
      ${input.mimeType}, ${input.fileSize}, ${input.uploadedBy}
    )
    RETURNING id, title, category, part, year, quarter, has_questions, has_corpus,
              has_handout, uploader, origin, is_original, parent_id, content_type,
              original_filename, mime_type, file_size, parse_status,
              parse_error, split_status, uploaded_by, created_at
  `;
  return mapMaterialRow(rows[0]);
}

export async function getMaterialFileInfo(id: string): Promise<{
  storage_bucket: string;
  storage_path: string;
  original_filename: string;
} | null> {
  if (!isUuid(id)) return null;
  const db = await getDb();
  const rows = await db<
    { storage_bucket: string; storage_path: string; original_filename: string }[]
  >`
    SELECT storage_bucket, storage_path, original_filename
    FROM materials
    WHERE id = ${id}
    LIMIT 1
  `;
  return rows[0] ?? null;
}

export type MaterialDeleteTarget = {
  id: string;
  is_original: boolean;
  storage_bucket: string;
  storage_path: string;
};

export async function getMaterialForDelete(
  id: string,
): Promise<MaterialDeleteTarget | null> {
  if (!isUuid(id)) return null;
  const db = await getDb();
  const rows = await db<MaterialDeleteTarget[]>`
    SELECT id, is_original, storage_bucket, storage_path
    FROM materials
    WHERE id = ${id}
    LIMIT 1
  `;
  return rows[0] ?? null;
}

export async function listChildMaterialsForDelete(
  parentId: string,
): Promise<MaterialDeleteTarget[]> {
  if (!isUuid(parentId)) return [];
  const db = await getDb();
  return db<MaterialDeleteTarget[]>`
    SELECT id, is_original, storage_bucket, storage_path
    FROM materials
    WHERE parent_id = ${parentId}
  `;
}

export async function deleteMaterialById(id: string): Promise<boolean> {
  if (!isUuid(id)) return false;
  const db = await getDb();
  const rows = await db<{ id: string }[]>`
    DELETE FROM materials WHERE id = ${id} RETURNING id
  `;
  return rows.length > 0;
}
