import { apiFetch, errorMessage } from "@/lib/api-client";

/** 通过 Edge Function 换取带签名的原文件地址并在新窗口打开 */
export async function openMaterialFile(id: string): Promise<void> {
  try {
    const res = await apiFetch(`/api/materials/${id}/file`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || typeof data.url !== "string") {
      window.alert(data.error ?? "获取文件失败，请稍后再试");
      return;
    }
    window.open(data.url, "_blank", "noopener,noreferrer");
  } catch (err) {
    window.alert(errorMessage(err, "获取文件失败，请稍后再试"));
  }
}
