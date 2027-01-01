import { Buffer } from "node:buffer";
const MAX_EXTRACT_CHARS = 120_000;

export class MaterialExtractError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MaterialExtractError";
  }
}

function normalizeExtractedText(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** 从原文件中提取纯文本（支持 .docx / .pdf（文字型）/ .txt / .md） */
export async function extractMaterialText(input: {
  data: ArrayBuffer;
  filename: string;
}): Promise<string> {
  const dotIndex = input.filename.lastIndexOf(".");
  const ext = dotIndex >= 0 ? input.filename.slice(dotIndex + 1).toLowerCase() : "";

  let rawText = "";

  if (ext === "txt" || ext === "md") {
    rawText = new TextDecoder("utf-8").decode(input.data);
  } else if (ext === "docx") {
    try {
      const mammoth = await import("npm:mammoth@1.13.1");
      const lib = mammoth.default ?? mammoth;
      const result = await lib.extractRawText({
        buffer: Buffer.from(input.data),
      });
      rawText = result.value ?? "";
    } catch {
      throw new MaterialExtractError(
        "Word 文件读取失败：请确认上传的是未损坏的 .docx 文件（旧版 .doc 请先另存为 .docx）",
      );
    }
  } else if (ext === "pdf") {
    try {
      const { extractText, getDocumentProxy } = await import("npm:unpdf@3.1.1");
      const pdf = await getDocumentProxy(new Uint8Array(input.data));
      const result = await extractText(pdf, { mergePages: true });
      rawText = result.text;
    } catch {
      throw new MaterialExtractError(
        "PDF 文件读取失败：请确认文件未损坏且未加密",
      );
    }

    if (rawText.replace(/\s/g, "").length < 20) {
      throw new MaterialExtractError(
        "该 PDF 未能提取到文字，可能是扫描件/图片型 PDF（暂不支持 OCR），请上传文字版 PDF 或先转换为 Word / TXT",
      );
    }
  } else {
    throw new MaterialExtractError("仅支持 .docx、.pdf、.txt、.md 文件");
  }

  const normalized = normalizeExtractedText(rawText);
  if (!normalized) {
    throw new MaterialExtractError("文件内容为空，未能提取到文字");
  }
  return normalized.length > MAX_EXTRACT_CHARS
    ? normalized.slice(0, MAX_EXTRACT_CHARS)
    : normalized;
}
