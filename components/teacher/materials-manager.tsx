"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  ALLOWED_MATERIAL_EXTENSIONS,
  formatFileSize,
  getFileExtension,
  getMaterialCategoryLabel,
  getMaterialMimeType,
  validateMaterialFile,
} from "@/lib/material-rules";
import type { MaterialParseStatus, MaterialRow } from "@/lib/material-types";

const PARSE_STATUS_STYLES: Record<
  MaterialParseStatus,
  { label: string; className: string }
> = {
  pending: { label: "待解析", className: "bg-slate-100 text-slate-600" },
  parsing: { label: "解析中", className: "bg-blue-100 text-blue-700" },
  parsed: { label: "待确认", className: "bg-yellow-100 text-yellow-700" },
  failed: { label: "解析失败", className: "bg-red-100 text-red-700" },
  confirmed: { label: "已确认", className: "bg-green-100 text-green-700" },
};

export default function MaterialsManager({
  initialMaterials,
}: {
  initialMaterials: MaterialRow[];
}) {
  const [materials, setMaterials] = useState(initialMaterials);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    setError("");
    setNotice("");
    const selected = e.target.files?.[0] ?? null;
    if (!selected) {
      setFile(null);
      return;
    }
    const validationError = validateMaterialFile({
      filename: selected.name,
      size: selected.size,
    });
    if (validationError) {
      setError(validationError);
      setFile(null);
      e.target.value = "";
      return;
    }
    setFile(selected);
  }

  async function handleUpload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setNotice("");
    if (!file) {
      setError("请先选择要上传的文件");
      return;
    }

    setUploading(true);
    try {
      const signRes = await fetch("/api/materials/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, size: file.size }),
      });
      const signData = await signRes.json().catch(() => ({}));
      if (!signRes.ok) {
        setError(signData.error ?? "获取上传地址失败，请稍后再试");
        return;
      }

      const putRes = await fetch(signData.signedUrl, {
        method: "PUT",
        headers: {
          "content-type": file.type || getMaterialMimeType(file.name),
          "x-upsert": "false",
        },
        body: file,
      });
      if (!putRes.ok) {
        setError("文件上传失败，请检查网络后重试");
        return;
      }

      const createRes = await fetch("/api/materials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          originalFilename: file.name,
          size: file.size,
          storagePath: signData.storagePath,
        }),
      });
      const createData = await createRes.json().catch(() => ({}));
      if (!createRes.ok) {
        setError(createData.error ?? "保存材料失败，请稍后再试");
        return;
      }

      const created: MaterialRow = createData.material;
      setMaterials((prev) => [created, ...prev]);
      setFile(null);
      setTitle("");
      setNotice("上传成功，原文件已保存到材料池。");
      if (fileInputRef.current) fileInputRef.current.value = "";
    } catch {
      setError("网络异常，请检查网络后重试");
    } finally {
      setUploading(false);
    }
  }

  const accept = ALLOWED_MATERIAL_EXTENSIONS.map((ext) => `.${ext}`).join(",");

  return (
    <div className="space-y-6">
      <section className="bg-white rounded-lg shadow p-5 space-y-4">
        <div>
          <h2 className="text-lg font-semibold">上传材料</h2>
          <p className="text-sm text-slate-500">
            支持 {accept}，单个文件不超过 20MB。原文件会永久保留，不会在解析后删除。
          </p>
        </div>

        <form onSubmit={handleUpload} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="materialTitle" className="block text-sm mb-1">
                标题（选填）
              </label>
              <input
                id="materialTitle"
                className="w-full border rounded px-3 py-2 text-sm"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="留空默认使用文件名"
                maxLength={200}
                disabled={uploading}
              />
            </div>
            <div>
              <label htmlFor="materialFile" className="block text-sm mb-1">
                原始文件
              </label>
              <input
                id="materialFile"
                ref={fileInputRef}
                type="file"
                accept={accept}
                onChange={handleFileChange}
                disabled={uploading}
                className="w-full text-sm border rounded px-3 py-1.5 file:mr-3 file:rounded file:border-0 file:bg-slate-100 file:px-3 file:py-1 file:text-sm file:text-slate-700"
              />
            </div>
          </div>

          {file && (
            <p className="text-xs text-slate-500">
              已选择：{file.name}（{formatFileSize(file.size)}，
              {getFileExtension(file.name).toUpperCase()}）
            </p>
          )}

          {notice && (
            <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded px-3 py-2">
              {notice}
            </p>
          )}
          {error && (
            <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={uploading || !file}
            className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {uploading ? "上传中…" : "上传到材料池"}
          </button>
        </form>
      </section>

      <section className="bg-white rounded-lg shadow p-5 space-y-4">
        <div>
          <h2 className="text-lg font-semibold">材料列表</h2>
          <p className="text-sm text-slate-500">共 {materials.length} 份材料</p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-slate-500 border-b">
              <tr>
                <th className="py-2 pr-3 font-medium">标题 / 原文件名</th>
                <th className="py-2 pr-3 font-medium">分类</th>
                <th className="py-2 pr-3 font-medium">大小</th>
                <th className="py-2 pr-3 font-medium">解析状态</th>
                <th className="py-2 pr-3 font-medium">上传者</th>
                <th className="py-2 pr-3 font-medium">上传日期</th>
                <th className="py-2 font-medium">原文件</th>
              </tr>
            </thead>
            <tbody>
              {materials.map((material) => {
                const status =
                  PARSE_STATUS_STYLES[material.parse_status] ??
                  PARSE_STATUS_STYLES.pending;
                return (
                  <tr key={material.id} className="border-b last:border-b-0">
                    <td className="py-2 pr-3">
                      <div className="font-medium">{material.title}</div>
                      <div className="text-xs text-slate-400">
                        {material.original_filename}
                      </div>
                    </td>
                    <td className="py-2 pr-3">
                      {getMaterialCategoryLabel(material.category)}
                    </td>
                    <td className="py-2 pr-3 text-slate-500">
                      {formatFileSize(material.file_size)}
                    </td>
                    <td className="py-2 pr-3">
                      <span
                        className={`inline-block rounded px-2 py-0.5 text-xs ${status.className}`}
                        title={material.parse_error ?? undefined}
                      >
                        {status.label}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-slate-500">
                      {material.uploader_name ?? "—"}
                    </td>
                    <td className="py-2 pr-3 text-slate-500">
                      {material.created_at.slice(0, 10)}
                    </td>
                    <td className="py-2">
                      <a
                        href={`/api/materials/${material.id}/file`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-blue-600 hover:underline"
                      >
                        查看原文件
                      </a>
                    </td>
                  </tr>
                );
              })}
              {materials.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="py-8 text-center text-slate-400"
                  >
                    还没有材料，先上传第一份题目原文件吧
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
