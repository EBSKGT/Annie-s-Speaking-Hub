export const MATERIAL_CATEGORIES = [{ value: "p1_bank", label: "P1 题库" }] as const;

export type MaterialCategory = (typeof MATERIAL_CATEGORIES)[number]["value"];

export const DEFAULT_MATERIAL_CATEGORY: MaterialCategory = "p1_bank";

export const MATERIAL_PARTS = [
  { value: 1, label: "P1" },
  { value: 2, label: "P2" },
  { value: 3, label: "P3" },
] as const;

export type MaterialPart = (typeof MATERIAL_PARTS)[number]["value"];

export const MATERIAL_SOURCES = [
  { value: "teacher_upload", label: "人工上传" },
  { value: "ai_generated", label: "AI 生成" },
] as const;

export type MaterialSource = (typeof MATERIAL_SOURCES)[number]["value"];

export const MATERIAL_ORIGINS = [
  { value: "human", label: "人工原创" },
  { value: "ai", label: "AI 生成" },
] as const;

export type MaterialOrigin = (typeof MATERIAL_ORIGINS)[number]["value"];

export const MATERIAL_CONTENT_TYPES = [
  { value: "question", label: "题目" },
  { value: "corpus", label: "语料" },
  { value: "handout", label: "讲义" },
] as const;

export type MaterialContentType =
  (typeof MATERIAL_CONTENT_TYPES)[number]["value"];

export const MATERIAL_QUARTERS = [
  { value: 1, label: "Q1（1–4 月）" },
  { value: 2, label: "Q2（5–8 月）" },
  { value: 3, label: "Q3（9–12 月）" },
] as const;

export type MaterialQuarter = (typeof MATERIAL_QUARTERS)[number]["value"];

export const ALLOWED_MATERIAL_EXTENSIONS = ["docx", "pdf", "txt", "md"] as const;

export const MAX_MATERIAL_FILE_SIZE = 20 * 1024 * 1024; // 20MB

const MIME_BY_EXTENSION: Record<string, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
  txt: "text/plain",
  md: "text/markdown",
};

export function isMaterialCategory(value: unknown): value is MaterialCategory {
  return (
    typeof value === "string" &&
    MATERIAL_CATEGORIES.some((category) => category.value === value)
  );
}

export function getMaterialCategoryLabel(value: string): string {
  return (
    MATERIAL_CATEGORIES.find((category) => category.value === value)?.label ??
    value
  );
}

export function isMaterialPart(value: unknown): value is MaterialPart {
  return value === 1 || value === 2 || value === 3;
}

export function getMaterialPartLabel(part: number): string {
  return MATERIAL_PARTS.find((item) => item.value === part)?.label ?? `P${part}`;
}

export function getMaterialSourceLabel(source: string): string {
  return (
    MATERIAL_SOURCES.find((item) => item.value === source)?.label ?? source
  );
}

export function isMaterialOrigin(value: unknown): value is MaterialOrigin {
  return value === "human" || value === "ai";
}

export function getMaterialOriginLabel(origin: string): string {
  return (
    MATERIAL_ORIGINS.find((item) => item.value === origin)?.label ?? origin
  );
}

export function getMaterialContentTypeLabel(contentType: string): string {
  return (
    MATERIAL_CONTENT_TYPES.find((item) => item.value === contentType)?.label ??
    contentType
  );
}

export function isMaterialQuarter(value: unknown): value is MaterialQuarter {
  return value === 1 || value === 2 || value === 3;
}

export function getQuarterShortLabel(quarter: number): string {
  return `Q${quarter}`;
}

export function formatMaterialSeason(year: number, quarter: number): string {
  return `${year} ${getQuarterShortLabel(quarter)}`;
}

export function validateMaterialSeason(input: {
  year: unknown;
  quarter: unknown;
}): string | null {
  const year =
    typeof input.year === "number" ? input.year : Number(input.year);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return "请填写正确的年份（2000–2100）";
  }
  if (!isMaterialQuarter(input.quarter)) {
    return "请选择季度（Q1 / Q2 / Q3）";
  }
  return null;
}

export function getFileExtension(filename: string): string {
  const index = filename.lastIndexOf(".");
  if (index < 0) return "";
  return filename.slice(index + 1).toLowerCase();
}

export function getMaterialMimeType(filename: string): string {
  const ext = getFileExtension(filename);
  return MIME_BY_EXTENSION[ext] ?? "application/octet-stream";
}

export function validateMaterialFile(input: {
  filename: string;
  size: number;
}): string | null {
  const filename = input.filename.trim();
  if (!filename) return "文件名不能为空";
  const ext = getFileExtension(filename);
  if (
    !ALLOWED_MATERIAL_EXTENSIONS.includes(
      ext as (typeof ALLOWED_MATERIAL_EXTENSIONS)[number],
    )
  ) {
    return "仅支持 .docx、.pdf、.txt、.md 文件，其他格式请先转换后再上传";
  }
  if (!Number.isFinite(input.size) || input.size <= 0) {
    return "文件大小不正确";
  }
  if (input.size > MAX_MATERIAL_FILE_SIZE) {
    return "文件不能超过 20MB";
  }
  return null;
}

/** 校验单个文件的必填标签（服务端与客户端共用） */
export function validateMaterialMetadata(input: {
  title: unknown;
  part: unknown;
  year: unknown;
  quarter: unknown;
  has_questions: unknown;
  has_corpus: unknown;
  has_handout: unknown;
  origin: unknown;
}): string | null {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title) return "请填写标题";
  if (title.length > 200) return "标题不能超过 200 个字";
  if (!isMaterialPart(input.part)) return "请选择题型（P1/P2/P3）";
  const seasonError = validateMaterialSeason({
    year: input.year,
    quarter: input.quarter,
  });
  if (seasonError) return seasonError;
  if (!isMaterialOrigin(input.origin)) {
    return "请选择内容来源（人工原创 / AI 生成）";
  }
  if (typeof input.has_questions !== "boolean") {
    return "请选择“是否包含题目”";
  }
  if (typeof input.has_corpus !== "boolean") {
    return "请选择“是否包含语料/参考答案”";
  }
  if (typeof input.has_handout !== "boolean") {
    return "请选择“是否包含讲义材料”";
  }
  return null;
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
