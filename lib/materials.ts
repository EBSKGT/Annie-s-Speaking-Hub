import "server-only";
import { getDb } from "./db";
import type { MaterialPart, MaterialSource } from "./material-rules";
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
  source: string;
  original_filename: string;
  mime_type: string | null;
  file_size: string | number | null;
  parse_status: MaterialParseStatus;
  parse_error: string | null;
  split_status: string;
  uploaded_by: number | null;
  uploader_name: string | null;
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
    source: (row.source === "ai_generated"
      ? "ai_generated"
      : "teacher_upload") as MaterialSource,
    original_filename: row.original_filename,
    mime_type: row.mime_type,
    file_size: row.file_size === null ? null : Number(row.file_size),
    parse_status: row.parse_status,
    parse_error: row.parse_error,
    split_status: row.split_status as MaterialSplitStatus,
    uploaded_by: row.uploaded_by,
    uploader_name: row.uploader_name,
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
           m.has_handout, m.source, m.original_filename, m.mime_type, m.file_size,
           m.parse_status, m.parse_error, m.split_status, m.uploaded_by,
           p.display_name AS uploader_name, m.created_at
    FROM materials m
    LEFT JOIN profiles p ON p.id = m.uploaded_by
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
  source: MaterialSource;
  originalFilename: string;
  storageBucket: string;
  storagePath: string;
  mimeType: string | null;
  fileSize: number;
  uploadedBy: number;
  uploaderName: string;
}): Promise<MaterialRow> {
  const db = await getDb();
  const rows = await db<Omit<MaterialDbRow, "uploader_name">[]>`
    INSERT INTO materials (
      title, category, part, has_questions, has_corpus, has_handout, source,
      original_filename, storage_bucket, storage_path, mime_type, file_size,
      uploaded_by
    )
    VALUES (
      ${input.title}, ${input.category}, ${input.part},
      ${input.hasQuestions}, ${input.hasCorpus}, ${input.hasHandout}, ${input.source},
      ${input.originalFilename}, ${input.storageBucket}, ${input.storagePath},
      ${input.mimeType}, ${input.fileSize}, ${input.uploadedBy}
    )
    RETURNING id, title, category, part, has_questions, has_corpus, has_handout,
              source, original_filename, mime_type, file_size, parse_status,
              parse_error, split_status, uploaded_by, created_at
  `;
  return mapMaterialRow({ ...rows[0], uploader_name: input.uploaderName });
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
