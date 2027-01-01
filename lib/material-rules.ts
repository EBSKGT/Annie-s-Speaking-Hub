export const MATERIAL_CATEGORIES = [{ value: "p1_bank", label: "P1 题库" }] as const;

export type MaterialCategory = (typeof MATERIAL_CATEGORIES)[number]["value"];

export const DEFAULT_MATERIAL_CATEGORY: MaterialCategory = "p1_bank";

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

export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
