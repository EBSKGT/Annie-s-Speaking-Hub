"use client";

import Link from "next/link";
import {
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from "react";
import {
  ALLOWED_MATERIAL_EXTENSIONS,
  MATERIAL_ORIGINS,
  MATERIAL_PARTS,
  MATERIAL_QUARTERS,
  formatFileSize,
  formatMaterialSeason,
  getFileExtension,
  getMaterialContentTypeLabel,
  getMaterialMimeType,
  getMaterialOriginLabel,
  getMaterialPartLabel,
  validateMaterialFile,
  validateMaterialMetadata,
  validateMaterialSeason,
  type MaterialOrigin,
  type MaterialPart,
} from "@/lib/material-rules";
import type { MaterialParseStatus, MaterialRow } from "@/lib/material-types";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { openMaterialFile } from "@/lib/materials-client";

const CONCURRENCY = 3;

const PARSE_STATUS_STYLES: Record<
  MaterialParseStatus,
  { label: string; className: string }
> = {
  pending: { label: "待解析", className: "bg-slate-100 text-slate-600" },
  parsing: { label: "解析中", className: "bg-blue-100 text-blue-700" },
  parsed: { label: "待确认", className: "bg-yellow-100 text-yellow-700" },
  failed: { label: "解析失败", className: "bg-red-100 text-red-700" },
  confirmed: { label: "已发布", className: "bg-green-100 text-green-700" },
};

export type SeasonValue = { year: number; quarter: number };

type UploadItemStatus =
  | "invalid"
  | "editing"
  | "uploading"
  | "saving"
  | "success"
  | "error";

type UploadItem = {
  id: string;
  file: File;
  title: string;
  part: MaterialPart | null;
  year: number;
  quarter: number;
  origin: MaterialOrigin | null;
  hasQuestions: boolean | null;
  hasCorpus: boolean | null;
  hasHandout: boolean | null;
  status: UploadItemStatus;
  progress: number;
  error: string;
};

function makeItemId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function createUploadItem(file: File, currentSeason: SeasonValue): UploadItem {
  const validationError = validateMaterialFile({
    filename: file.name,
    size: file.size,
  });
  return {
    id: makeItemId(),
    file,
    title: file.name.replace(/\.[^.]+$/, "") || file.name,
    part: null,
    year: currentSeason.year,
    quarter: currentSeason.quarter,
    origin: null,
    hasQuestions: null,
    hasCorpus: null,
    hasHandout: null,
    status: validationError ? "invalid" : "editing",
    progress: 0,
    error: validationError ?? "",
  };
}

function metadataErrorFor(item: UploadItem): string | null {
  return validateMaterialMetadata({
    title: item.title,
    part: item.part,
    year: item.year,
    quarter: item.quarter,
    origin: item.origin,
    has_questions: item.hasQuestions,
    has_corpus: item.hasCorpus,
    has_handout: item.hasHandout,
  });
}

function putWithProgress(
  url: string,
  file: File,
  onProgress: (percent: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader(
      "content-type",
      file.type || getMaterialMimeType(file.name),
    );
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`文件上传失败（HTTP ${xhr.status}）`));
    };
    xhr.onerror = () =>
      reject(
        new Error(
          "文件上传失败：网络中断、存储桶 CORS 未放行或签名地址不可用",
        ),
      );
    xhr.onabort = () => reject(new Error("上传已取消"));
    xhr.send(file);
  });
}

function BooleanChoice({
  label,
  name,
  value,
  onChange,
  disabled,
}: {
  label: string;
  name: string;
  value: boolean | null;
  onChange: (value: boolean) => void;
  disabled: boolean;
}) {
  const baseClass =
    "inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-sm cursor-pointer";
  return (
    <div>
      <div className="text-xs text-slate-500 mb-1">{label}（必选）</div>
      <div className="flex gap-2">
        <label
          className={`${baseClass} ${
            value === true
              ? "border-blue-500 bg-blue-50 text-blue-700"
              : "border-slate-300 bg-white"
          } ${disabled ? "opacity-60 cursor-not-allowed" : ""}`}
        >
          <input
            type="radio"
            name={name}
            checked={value === true}
            onChange={() => onChange(true)}
            disabled={disabled}
            className="accent-blue-600"
          />
          是
        </label>
        <label
          className={`${baseClass} ${
            value === false
              ? "border-blue-500 bg-blue-50 text-blue-700"
              : "border-slate-300 bg-white"
          } ${disabled ? "opacity-60 cursor-not-allowed" : ""}`}
        >
          <input
            type="radio"
            name={name}
            checked={value === false}
            onChange={() => onChange(false)}
            disabled={disabled}
            className="accent-blue-600"
          />
          否
        </label>
      </div>
      {value === null && !disabled && (
        <p className="text-[11px] text-amber-600 mt-1">未选择</p>
      )}
    </div>
  );
}

function OriginChoice({
  name,
  value,
  onChange,
  disabled,
}: {
  name: string;
  value: MaterialOrigin | null;
  onChange: (value: MaterialOrigin) => void;
  disabled: boolean;
}) {
  return (
    <div>
      <div className="text-xs text-slate-500 mb-1">内容来源（必选）</div>
      <div className="flex flex-wrap gap-2">
        {MATERIAL_ORIGINS.map((origin) => (
          <label
            key={origin.value}
            className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-sm cursor-pointer ${
              value === origin.value
                ? "border-blue-500 bg-blue-50 text-blue-700"
                : "border-slate-300 bg-white"
            } ${disabled ? "opacity-60 cursor-not-allowed" : ""}`}
          >
            <input
              type="radio"
              name={name}
              checked={value === origin.value}
              onChange={() => onChange(origin.value)}
              disabled={disabled}
              className="accent-blue-600"
            />
            {origin.label}
          </label>
        ))}
      </div>
      {value === null && !disabled && (
        <p className="text-[11px] text-amber-600 mt-1">未选择</p>
      )}
    </div>
  );
}

function StatusBadge({ item }: { item: UploadItem }) {
  let label = "待上传";
  let className = "bg-slate-100 text-slate-600";
  if (item.status === "invalid") {
    label = "无法上传";
    className = "bg-red-100 text-red-700";
  } else if (item.status === "editing" && metadataErrorFor(item)) {
    label = "待补全";
    className = "bg-amber-100 text-amber-700";
  } else if (item.status === "uploading") {
    label = `上传中 ${item.progress}%`;
    className = "bg-blue-100 text-blue-700";
  } else if (item.status === "saving") {
    label = "保存中…";
    className = "bg-blue-100 text-blue-700";
  } else if (item.status === "success") {
    label = "成功";
    className = "bg-green-100 text-green-700";
  } else if (item.status === "error") {
    label = "失败";
    className = "bg-red-100 text-red-700";
  }
  return (
    <span className={`inline-block rounded px-2 py-0.5 text-xs ${className}`}>
      {label}
    </span>
  );
}

export default function MaterialsManager({
  initialMaterials,
  currentSeason,
}: {
  initialMaterials: MaterialRow[];
  currentSeason: SeasonValue;
}) {
  const [materials, setMaterials] = useState(initialMaterials);
  const [items, setItems] = useState<UploadItem[]>([]);
  const [dragging, setDragging] = useState(false);
  const [uploadingBatch, setUploadingBatch] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [partFilter, setPartFilter] = useState("all");
  const [contentFilter, setContentFilter] = useState("all");
  const [originFilter, setOriginFilter] = useState("all");
  const [deleteTarget, setDeleteTarget] = useState<MaterialRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [seasonEdit, setSeasonEdit] = useState<{
    id: string;
    year: number;
    quarter: number;
  } | null>(null);
  const [savingSeasonId, setSavingSeasonId] = useState<string | null>(null);
  const [seasonError, setSeasonError] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const accept = ALLOWED_MATERIAL_EXTENSIONS.map((ext) => `.${ext}`).join(",");
  const editingItems = items.filter((item) => item.status === "editing");
  const incompleteItems = editingItems.filter(
    (item) => metadataErrorFor(item) !== null,
  );
  const canUpload =
    !uploadingBatch && editingItems.length > 0 && incompleteItems.length === 0;

  const filteredMaterials = useMemo(() => {
    return materials.filter((material) => {
      if (partFilter !== "all" && String(material.part) !== partFilter) {
        return false;
      }
      if (originFilter !== "all" && material.origin !== originFilter) {
        return false;
      }
      if (contentFilter === "questions" && !material.has_questions) {
        return false;
      }
      if (contentFilter === "corpus" && !material.has_corpus) {
        return false;
      }
      if (contentFilter === "handout" && !material.has_handout) {
        return false;
      }
      return true;
    });
  }, [materials, partFilter, contentFilter, originFilter]);

  function updateItem(id: string, patch: Partial<UploadItem>) {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  }

  function addFiles(files: File[]) {
    if (files.length === 0) return;
    setError("");
    setNotice("");
    setItems((prev) => [
      ...prev,
      ...files.map((file) => createUploadItem(file, currentSeason)),
    ]);
  }

  function handleInputChange(e: ChangeEvent<HTMLInputElement>) {
    addFiles(Array.from(e.target.files ?? []));
    e.target.value = "";
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    if (uploadingBatch) return;
    addFiles(Array.from(e.dataTransfer.files ?? []));
  }

  function removeItem(id: string) {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }

  async function uploadSingle(item: UploadItem): Promise<boolean> {
    updateItem(item.id, { status: "uploading", progress: 0, error: "" });
    try {
      const signRes = await apiFetch("/api/materials/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: item.file.name, size: item.file.size }),
      });
      const signData = await signRes.json().catch(() => ({}));
      if (!signRes.ok) {
        throw new Error(signData.error ?? "获取上传地址失败，请稍后再试");
      }

      await putWithProgress(signData.signedUrl, item.file, (percent) => {
        updateItem(item.id, { progress: percent });
      });
      updateItem(item.id, { progress: 100, status: "saving" });

      const createRes = await apiFetch("/api/materials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: item.title.trim(),
          originalFilename: item.file.name,
          size: item.file.size,
          storagePath: signData.storagePath,
          part: item.part,
          year: item.year,
          quarter: item.quarter,
          origin: item.origin,
          has_questions: item.hasQuestions,
          has_corpus: item.hasCorpus,
          has_handout: item.hasHandout,
        }),
      });
      const createData = await createRes.json().catch(() => ({}));
      if (!createRes.ok) {
        throw new Error(createData.error ?? "保存材料失败，请稍后再试");
      }

      const created: MaterialRow = createData.material;
      setMaterials((prev) => [created, ...prev]);
      updateItem(item.id, { status: "success", progress: 100, error: "" });
      return true;
    } catch (err) {
      updateItem(item.id, {
        status: "error",
        error: err instanceof Error ? err.message : "上传失败，请重试",
      });
      return false;
    }
  }

  async function handleUpload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (uploadingBatch) return;
    setError("");
    setNotice("");
    const pending = items.filter((item) => item.status === "editing");
    if (pending.length === 0) {
      setError("请先选择文件并填写标签");
      return;
    }
    if (pending.some((item) => metadataErrorFor(item) !== null)) {
      setError("还有文件未补全必填标签，请补全后再上传");
      return;
    }

    setUploadingBatch(true);
    let successCount = 0;
    let failedCount = 0;
    try {
      let cursor = 0;
      const worker = async () => {
        while (cursor < pending.length) {
          const item = pending[cursor];
          cursor += 1;
          const ok = await uploadSingle(item);
          if (ok) successCount += 1;
          else failedCount += 1;
        }
      };
      const workerCount = Math.min(CONCURRENCY, pending.length);
      await Promise.all(
        Array.from({ length: workerCount }, () => worker()),
      );
      if (failedCount === 0) {
        setNotice(`上传完成：成功 ${successCount} 个文件。`);
      } else {
        setNotice(
          `上传完成：成功 ${successCount} 个，失败 ${failedCount} 个，请查看失败原因。`,
        );
      }
    } finally {
      setUploadingBatch(false);
    }
  }

  function startSeasonEdit(material: MaterialRow) {
    setSeasonError("");
    setSeasonEdit({
      id: material.id,
      year: material.year,
      quarter: material.quarter,
    });
  }

  async function saveSeasonEdit() {
    if (!seasonEdit) return;
    const validation = validateMaterialSeason({
      year: seasonEdit.year,
      quarter: seasonEdit.quarter,
    });
    if (validation) {
      setSeasonError(validation);
      return;
    }
    setSavingSeasonId(seasonEdit.id);
    setSeasonError("");
    try {
      const res = await apiFetch(`/api/materials/${seasonEdit.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          year: seasonEdit.year,
          quarter: seasonEdit.quarter,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSeasonError(data.error ?? "修改季度失败，请稍后再试");
        return;
      }
      const updated: MaterialRow = data.material;
      setMaterials((prev) =>
        prev.map((material) => {
          if (material.id === updated.id) return updated;
          if (material.parent_id === updated.id) {
            return {
              ...material,
              year: updated.year,
              quarter: updated.quarter,
            };
          }
          return material;
        }),
      );
      setNotice(
        `已将「${updated.title}」的季度修改为 ${formatMaterialSeason(
          updated.year,
          updated.quarter,
        )}。`,
      );
      setSeasonEdit(null);
    } catch (err) {
      setSeasonError(errorMessage(err, "保存失败，请稍后重试"));
    } finally {
      setSavingSeasonId(null);
    }
  }

  function openDeleteConfirm(material: MaterialRow) {
    setDeleteError("");
    setDeleteTarget(material);
  }

  function closeDeleteConfirm() {
    if (deleting) return;
    setDeleteTarget(null);
    setDeleteError("");
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError("");
    try {
      const res = await apiFetch(`/api/materials/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDeleteError(data.error ?? "删除失败，请稍后再试");
        return;
      }

      const deletedIds = new Set<string>(
        Array.isArray(data.deletedIds) && data.deletedIds.length > 0
          ? data.deletedIds
          : [deleteTarget.id],
      );
      const wasOriginal = deleteTarget.is_original;
      const targetId = deleteTarget.id;
      setMaterials((prev) =>
        prev.filter(
          (material) =>
            !deletedIds.has(material.id) &&
            !(wasOriginal && material.parent_id === targetId),
        ),
      );
      setNotice(
        wasOriginal
          ? `已删除原文件${
              deletedIds.size > 1 ? `及 ${deletedIds.size - 1} 个拆分件` : ""
            }。`
          : "已删除该拆分件。",
      );
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(errorMessage(err, "删除失败，请稍后再试"));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="bg-white rounded-lg shadow p-5 space-y-4">
        <div>
          <h2 className="text-lg font-semibold">上传材料</h2>
          <p className="text-sm text-slate-500">
            支持一次选择或拖入多个文件（{accept}，单个不超过 20MB）。每个文件需单独填写标题、题型、季度、内容来源和内容标签；上传者自动记录为当前老师姓名，季度后续可在列表修改。
          </p>
        </div>

        <form onSubmit={handleUpload} className="space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!uploadingBatch) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            className={`rounded-lg border-2 border-dashed p-4 transition-colors ${
              dragging
                ? "border-blue-500 bg-blue-50"
                : "border-slate-300 bg-slate-50"
            }`}
          >
            <label
              htmlFor="materialFiles"
              className="block text-sm font-medium mb-2"
            >
              选择原始文件（可多选）
            </label>
            <input
              id="materialFiles"
              ref={fileInputRef}
              type="file"
              multiple
              accept={accept}
              onChange={handleInputChange}
              disabled={uploadingBatch}
              className="w-full text-sm file:mr-3 file:rounded file:border-0 file:bg-slate-200 file:px-3 file:py-1.5 file:text-sm file:text-slate-700"
            />
            <p className="text-xs text-slate-500 mt-2">
              提示：也可以把多个文件直接拖拽到这块区域
            </p>
          </div>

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

          {items.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold">
                  待上传文件 / 上传结果（{items.length}）
                </h3>
                <button
                  type="button"
                  onClick={() => setItems([])}
                  disabled={uploadingBatch}
                  className="text-xs text-slate-500 hover:text-red-600 disabled:opacity-50"
                >
                  清空上传列表
                </button>
              </div>

              {items.map((item, index) => {
                const fieldsDisabled =
                  uploadingBatch || item.status !== "editing";
                const metaError =
                  item.status === "editing" ? metadataErrorFor(item) : null;

                return (
                  <div
                    key={item.id}
                    className="border rounded-lg p-4 space-y-3 bg-slate-50/60"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">
                          {index + 1}. {item.file.name}
                        </div>
                        <div className="text-xs text-slate-500">
                          {formatFileSize(item.file.size)} ·{" "}
                          {getFileExtension(item.file.name).toUpperCase() ||
                            "未知格式"}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <StatusBadge item={item} />
                        {item.status !== "uploading" &&
                          item.status !== "saving" && (
                            <button
                              type="button"
                              onClick={() => removeItem(item.id)}
                              disabled={uploadingBatch}
                              className="text-xs text-slate-500 hover:text-red-600 disabled:opacity-50"
                            >
                              移除
                            </button>
                          )}
                      </div>
                    </div>

                    {item.status === "invalid" ? (
                      <p className="text-xs text-red-600">{item.error}</p>
                    ) : (
                      <>
                        <div className="grid gap-3 md:grid-cols-2">
                          <div>
                            <label
                              htmlFor={`title-${item.id}`}
                              className="block text-xs text-slate-500 mb-1"
                            >
                              标题（必填）
                            </label>
                            <input
                              id={`title-${item.id}`}
                              value={item.title}
                              onChange={(e) =>
                                updateItem(item.id, { title: e.target.value })
                              }
                              disabled={fieldsDisabled}
                              maxLength={200}
                              placeholder="该文件的标题/名称"
                              className="w-full border rounded px-3 py-1.5 text-sm bg-white disabled:bg-slate-100"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`part-${item.id}`}
                              className="block text-xs text-slate-500 mb-1"
                            >
                              题型（必选）
                            </label>
                            <select
                              id={`part-${item.id}`}
                              value={item.part ?? ""}
                              onChange={(e) =>
                                updateItem(item.id, {
                                  part: e.target.value
                                    ? (Number(e.target.value) as MaterialPart)
                                    : null,
                                })
                              }
                              disabled={fieldsDisabled}
                              className="w-full border rounded px-3 py-1.5 text-sm bg-white disabled:bg-slate-100"
                            >
                              <option value="">请选择题型</option>
                              {MATERIAL_PARTS.map((partOption) => (
                                <option
                                  key={partOption.value}
                                  value={partOption.value}
                                >
                                  {partOption.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                          <div>
                            <label
                              htmlFor={`year-${item.id}`}
                              className="block text-xs text-slate-500 mb-1"
                            >
                              年份（必填）
                            </label>
                            <input
                              id={`year-${item.id}`}
                              type="number"
                              min={2000}
                              max={2100}
                              value={item.year}
                              onChange={(e) =>
                                updateItem(item.id, {
                                  year: Number(e.target.value),
                                })
                              }
                              disabled={fieldsDisabled}
                              className="w-full border rounded px-3 py-1.5 text-sm bg-white disabled:bg-slate-100"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`quarter-${item.id}`}
                              className="block text-xs text-slate-500 mb-1"
                            >
                              季度（必选）
                            </label>
                            <select
                              id={`quarter-${item.id}`}
                              value={item.quarter}
                              onChange={(e) =>
                                updateItem(item.id, {
                                  quarter: Number(e.target.value),
                                })
                              }
                              disabled={fieldsDisabled}
                              className="w-full border rounded px-3 py-1.5 text-sm bg-white disabled:bg-slate-100"
                            >
                              {MATERIAL_QUARTERS.map((quarterOption) => (
                                <option
                                  key={quarterOption.value}
                                  value={quarterOption.value}
                                >
                                  {quarterOption.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <OriginChoice
                            name={`origin-${item.id}`}
                            value={item.origin}
                            onChange={(value) =>
                              updateItem(item.id, { origin: value })
                            }
                            disabled={fieldsDisabled}
                          />
                          <BooleanChoice
                            label="是否包含题目"
                            name={`questions-${item.id}`}
                            value={item.hasQuestions}
                            onChange={(value) =>
                              updateItem(item.id, { hasQuestions: value })
                            }
                            disabled={fieldsDisabled}
                          />
                          <BooleanChoice
                            label="是否包含语料/参考答案"
                            name={`corpus-${item.id}`}
                            value={item.hasCorpus}
                            onChange={(value) =>
                              updateItem(item.id, { hasCorpus: value })
                            }
                            disabled={fieldsDisabled}
                          />
                          <BooleanChoice
                            label="是否包含讲义材料"
                            name={`handout-${item.id}`}
                            value={item.hasHandout}
                            onChange={(value) =>
                              updateItem(item.id, { hasHandout: value })
                            }
                            disabled={fieldsDisabled}
                          />
                        </div>

                        {metaError && (
                          <p className="text-xs text-amber-700">
                            还需补全：{metaError}
                          </p>
                        )}

                        {item.status === "uploading" && (
                          <div className="space-y-1">
                            <div className="h-1.5 w-full rounded bg-slate-200 overflow-hidden">
                              <div
                                className="h-full bg-blue-500 transition-all"
                                style={{ width: `${item.progress}%` }}
                              />
                            </div>
                          </div>
                        )}

                        {item.status === "saving" && (
                          <p className="text-xs text-blue-600">
                            文件已上传，正在保存材料记录…
                          </p>
                        )}

                        {item.status === "success" && (
                          <p className="text-xs text-green-700">
                            上传成功，已保存到材料池。
                          </p>
                        )}

                        {item.status === "error" && (
                          <div className="flex flex-wrap items-center gap-2 text-xs text-red-600">
                            <span>失败原因：{item.error}</span>
                            <button
                              type="button"
                              onClick={() =>
                                updateItem(item.id, {
                                  status: "editing",
                                  progress: 0,
                                  error: "",
                                })
                              }
                              disabled={uploadingBatch}
                              className="rounded border border-red-300 px-2 py-0.5 hover:bg-red-50 disabled:opacity-50"
                            >
                              重试
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {items.length > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={!canUpload}
                className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {uploadingBatch
                  ? "正在上传…"
                  : `上传全部待上传文件（${editingItems.length}）`}
              </button>
              {!uploadingBatch && incompleteItems.length > 0 && (
                <span className="text-xs text-amber-700">
                  还有 {incompleteItems.length} 个文件未补全必填标签
                </span>
              )}
            </div>
          )}
        </form>
      </section>

      <section className="bg-white rounded-lg shadow p-5 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">材料列表</h2>
            <p className="text-sm text-slate-500">
              共 {materials.length} 份材料
              {filteredMaterials.length !== materials.length
                ? `（筛选后 ${filteredMaterials.length} 份）`
                : ""}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-sm">
            <select
              aria-label="按题型筛选"
              value={partFilter}
              onChange={(e) => setPartFilter(e.target.value)}
              className="border rounded px-2 py-1.5 bg-white"
            >
              <option value="all">全部题型</option>
              {MATERIAL_PARTS.map((partOption) => (
                <option key={partOption.value} value={partOption.value}>
                  {partOption.label}
                </option>
              ))}
            </select>
            <select
              aria-label="按内容筛选"
              value={contentFilter}
              onChange={(e) => setContentFilter(e.target.value)}
              className="border rounded px-2 py-1.5 bg-white"
            >
              <option value="all">全部内容</option>
              <option value="questions">含题目</option>
              <option value="corpus">含语料/参考答案</option>
              <option value="handout">含讲义材料</option>
            </select>
            <select
              aria-label="按内容来源筛选"
              value={originFilter}
              onChange={(e) => setOriginFilter(e.target.value)}
              className="border rounded px-2 py-1.5 bg-white"
            >
              <option value="all">全部来源</option>
              {MATERIAL_ORIGINS.map((originOption) => (
                <option key={originOption.value} value={originOption.value}>
                  {originOption.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {seasonError && (
          <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
            {seasonError}
          </p>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-slate-500 border-b">
              <tr>
                <th className="py-2 pr-3 font-medium">标题 / 文件</th>
                <th className="py-2 pr-3 font-medium">题型</th>
                <th className="py-2 pr-3 font-medium">季度</th>
                <th className="py-2 pr-3 font-medium">内容标签</th>
                <th className="py-2 pr-3 font-medium">上传者 · 来源</th>
                <th className="py-2 pr-3 font-medium">大小</th>
                <th className="py-2 pr-3 font-medium">解析状态</th>
                <th className="py-2 pr-3 font-medium">上传日期</th>
                <th className="py-2 pr-3 font-medium">文件</th>
                <th className="py-2 font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {filteredMaterials.map((material) => {
                const status =
                  PARSE_STATUS_STYLES[material.parse_status] ??
                  PARSE_STATUS_STYLES.pending;
                return (
                  <tr key={material.id} className="border-b last:border-b-0">
                    <td className="py-2 pr-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium">{material.title}</span>
                        {!material.is_original && (
                          <span className="inline-block rounded bg-purple-100 px-1.5 py-0.5 text-[11px] text-purple-700">
                            拆分件
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-400">
                        {material.original_filename}
                      </div>
                    </td>
                    <td className="py-2 pr-3">
                      <span className="inline-block rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                        {getMaterialPartLabel(material.part)}
                      </span>
                    </td>
                    <td className="py-2 pr-3">
                      {material.is_original ? (
                        seasonEdit?.id === material.id ? (
                          <div className="flex flex-col gap-1">
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min={2000}
                                max={2100}
                                aria-label="年份"
                                value={seasonEdit.year}
                                onChange={(e) =>
                                  setSeasonEdit((prev) =>
                                    prev
                                      ? { ...prev, year: Number(e.target.value) }
                                      : prev,
                                  )
                                }
                                disabled={savingSeasonId === material.id}
                                className="w-20 border rounded px-1.5 py-0.5 text-xs bg-white disabled:bg-slate-100"
                              />
                              <select
                                aria-label="季度"
                                value={seasonEdit.quarter}
                                onChange={(e) =>
                                  setSeasonEdit((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          quarter: Number(e.target.value),
                                        }
                                      : prev,
                                  )
                                }
                                disabled={savingSeasonId === material.id}
                                className="border rounded px-1 py-0.5 text-xs bg-white disabled:bg-slate-100"
                              >
                                {MATERIAL_QUARTERS.map((quarterOption) => (
                                  <option
                                    key={quarterOption.value}
                                    value={quarterOption.value}
                                  >
                                    Q{quarterOption.value}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="flex items-center gap-2 text-xs">
                              <button
                                type="button"
                                onClick={saveSeasonEdit}
                                disabled={savingSeasonId === material.id}
                                className="text-blue-600 hover:underline disabled:opacity-50"
                              >
                                {savingSeasonId === material.id
                                  ? "保存中…"
                                  : "保存"}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setSeasonEdit(null);
                                  setSeasonError("");
                                }}
                                disabled={savingSeasonId === material.id}
                                className="text-slate-500 hover:underline disabled:opacity-50"
                              >
                                取消
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-slate-700">
                              {formatMaterialSeason(
                                material.year,
                                material.quarter,
                              )}
                            </span>
                            <button
                              type="button"
                              onClick={() => startSeasonEdit(material)}
                              className="text-xs text-blue-600 hover:underline"
                            >
                              修改
                            </button>
                          </div>
                        )
                      ) : (
                        <span className="text-xs text-slate-500">
                          {formatMaterialSeason(material.year, material.quarter)}
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3">
                      <div className="flex flex-wrap gap-1">
                        {material.is_original ? (
                          <>
                            {material.has_questions && (
                              <span className="inline-block rounded bg-blue-100 px-2 py-0.5 text-xs text-blue-700">
                                题目
                              </span>
                            )}
                            {material.has_corpus && (
                              <span className="inline-block rounded bg-purple-100 px-2 py-0.5 text-xs text-purple-700">
                                语料
                              </span>
                            )}
                            {material.has_handout && (
                              <span className="inline-block rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-700">
                                讲义
                              </span>
                            )}
                            {!material.has_questions &&
                              !material.has_corpus &&
                              !material.has_handout && (
                                <span className="text-xs text-slate-400">—</span>
                              )}
                          </>
                        ) : (
                          <span className="inline-block rounded bg-purple-100 px-2 py-0.5 text-xs text-purple-700">
                            {material.content_type
                              ? getMaterialContentTypeLabel(
                                  material.content_type,
                                )
                              : "拆分件"}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2 pr-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-slate-700">
                          {material.uploader || "—"}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-xs ${
                            material.origin === "ai"
                              ? "bg-purple-100 text-purple-700"
                              : "bg-green-100 text-green-700"
                          }`}
                        >
                          {getMaterialOriginLabel(material.origin)}
                        </span>
                      </div>
                    </td>
                    <td className="py-2 pr-3 text-slate-500">
                      {formatFileSize(material.file_size)}
                    </td>
                    <td className="py-2 pr-3">
                      {material.is_original ? (
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-xs ${status.className}`}
                          title={material.parse_error ?? undefined}
                        >
                          {status.label}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">拆分件</span>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-slate-500">
                      {material.created_at.slice(0, 10)}
                    </td>
                    <td className="py-2 pr-3">
                      <button
                        type="button"
                        onClick={() => void openMaterialFile(material.id)}
                        className="text-blue-600 hover:underline"
                      >
                        {material.is_original ? "查看原文件" : "查看文件"}
                      </button>
                    </td>
                    <td className="py-2">
                      <div className="flex items-center gap-2">
                        {material.is_original && (
                          <Link
                            href={`/teacher/materials/detail/?id=${material.id}`}
                            className="text-blue-600 hover:underline whitespace-nowrap"
                          >
                            {material.parse_status === "confirmed"
                              ? "查看/重新发布"
                              : material.parse_status === "parsed"
                                ? "预览与发布"
                                : "解析与发布"}
                          </Link>
                        )}
                        <button
                          type="button"
                          onClick={() => openDeleteConfirm(material)}
                          className="text-red-600 hover:underline"
                        >
                          删除
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredMaterials.length === 0 && (
                <tr>
                  <td
                    colSpan={10}
                    className="py-8 text-center text-slate-400"
                  >
                    {materials.length === 0
                      ? "还没有材料，先上传第一份文件吧"
                      : "当前筛选条件下没有材料"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-lg bg-white p-5 shadow-lg space-y-4">
            <h3 className="text-lg font-semibold">
              {deleteTarget.is_original ? "删除原文件" : "删除拆分件"}
            </h3>
            <p className="text-sm text-slate-600">
              {deleteTarget.is_original
                ? `将同时删除原文件「${deleteTarget.title}」、其下 ${
                    materials.filter(
                      (material) => material.parent_id === deleteTarget.id,
                    ).length
                  } 个拆分件，以及 Supabase Storage 中对应的原文件和子文件。删除后不可恢复。`
                : `将只删除拆分件「${deleteTarget.title}」及其对应的 Storage 文件，不影响原文件。删除后不可恢复。`}
            </p>
            {deleteError && (
              <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
                {deleteError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={closeDeleteConfirm}
                disabled={deleting}
                className="rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 disabled:opacity-60"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="rounded bg-red-600 px-3 py-1.5 text-sm text-white hover:bg-red-700 disabled:opacity-60"
              >
                {deleting ? "删除中…" : "确认删除"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
