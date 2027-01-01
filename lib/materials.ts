import "server-only";
import { getDb } from "./db";
import type {
  MaterialContentType,
  MaterialOrigin,
  MaterialPart,
} from "./material-rules";
import type {
  MaterialParseStatus,
  MaterialRow,
  MaterialSplitStatus,
} from "./material-types";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

type MaterialDbRow = {
  id: string;
  title: string;
  category: string;
  part: number;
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
    SELECT m.id, m.title, m.category, m.part, m.has_questions, m.has_corpus,
           m.has_handout, m.uploader, m.origin, m.is_original, m.parent_id,
           m.content_type, m.original_filename, m.mime_type, m.file_size,
           m.parse_status, m.parse_error, m.split_status, m.uploaded_by,
           m.created_at
    FROM materials m
    ORDER BY m.created_at DESC
  `;
  return rows.map(mapMaterialRow);
}

export async function createMaterialRecord(input: {
  title: string;
  category: string;
  part: MaterialPart;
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
      title, category, part, has_questions, has_corpus, has_handout,
      source, uploader, origin, is_original, parent_id, content_type,
      original_filename, storage_bucket, storage_path, mime_type, file_size,
      uploaded_by
    )
    VALUES (
      ${input.title}, ${input.category}, ${input.part},
      ${input.hasQuestions}, ${input.hasCorpus}, ${input.hasHandout},
      ${legacySource}, ${input.uploader}, ${input.origin}, true, NULL, NULL,
      ${input.originalFilename}, ${input.storageBucket}, ${input.storagePath},
      ${input.mimeType}, ${input.fileSize}, ${input.uploadedBy}
    )
    RETURNING id, title, category, part, has_questions, has_corpus, has_handout,
              uploader, origin, is_original, parent_id, content_type,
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
