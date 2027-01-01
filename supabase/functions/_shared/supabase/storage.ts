import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.121.0";

export const MATERIALS_BUCKET = "materials";
export const MATERIAL_DOWNLOAD_URL_TTL_SECONDS = 60 * 60;

let client: SupabaseClient | null = null;
let bucketReady: Promise<void> | null = null;

export function isStorageNotConfiguredError(err: unknown): err is Error {
  return err instanceof Error && err.message.startsWith("存储未配置");
}

function getSupabase(): SupabaseClient {
  const url =
    Deno.env.get("NEXT_PUBLIC_SUPABASE_URL")?.trim() ||
    Deno.env.get("SUPABASE_URL")?.trim();
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim();
  if (!url || !serviceRoleKey) {
    throw new Error(
      "存储未配置：缺少 SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY",
    );
  }
  if (!client) {
    client = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}

async function ensureMaterialsBucket(): Promise<void> {
  if (!bucketReady) {
    bucketReady = (async () => {
      const storage = getSupabase().storage;
      const { data: buckets, error } = await storage.listBuckets();
      if (error) throw error;
      if (buckets.some((bucket) => bucket.name === MATERIALS_BUCKET)) return;
      const { error: createError } = await storage.createBucket(
        MATERIALS_BUCKET,
        { public: false },
      );
      if (createError && !/already exists/i.test(createError.message)) {
        throw createError;
      }
    })().catch((err) => {
      bucketReady = null;
      throw err;
    });
  }
  await bucketReady;
}

/** 为指定对象路径生成一次性签名上传地址（有效期 2 小时，由 Supabase 控制） */
export async function createMaterialUploadTarget(path: string): Promise<{
  signedUrl: string;
  token: string;
  path: string;
}> {
  await ensureMaterialsBucket();
  const { data, error } = await getSupabase()
    .storage.from(MATERIALS_BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data) {
    throw error ?? new Error("生成上传地址失败");
  }
  return { signedUrl: data.signedUrl, token: data.token, path: data.path };
}

export async function materialObjectExists(path: string): Promise<boolean> {
  if (!path) return false;
  const { data, error } = await getSupabase()
    .storage.from(MATERIALS_BUCKET)
    .exists(path);
  if (error) throw error;
  return data;
}

export async function createMaterialDownloadUrl(path: string): Promise<string> {
  const { data, error } = await getSupabase()
    .storage.from(MATERIALS_BUCKET)
    .createSignedUrl(path, MATERIAL_DOWNLOAD_URL_TTL_SECONDS);
  if (error || !data) {
    throw error ?? new Error("生成下载地址失败");
  }
  return data.signedUrl;
}

export async function removeMaterialObject(path: string): Promise<void> {
  await removeStorageObjects([{ bucket: MATERIALS_BUCKET, path }]);
}

/** 服务端读取原文件内容（用于 AI 解析文本提取） */
export async function downloadMaterialObject(
  path: string,
): Promise<ArrayBuffer> {
  const { data, error } = await getSupabase()
    .storage.from(MATERIALS_BUCKET)
    .download(path);
  if (error || !data) {
    throw error ?? new Error("下载原文件失败");
  }
  return data.arrayBuffer();
}

/** 上传/覆盖拆分件 JSON 文件，返回 UTF-8 字节数 */
export async function uploadMaterialJsonObject(
  path: string,
  content: string,
): Promise<{ size: number }> {
  const bytes = new TextEncoder().encode(content);
  const { error } = await getSupabase()
    .storage.from(MATERIALS_BUCKET)
    .upload(path, content, {
      upsert: true,
      contentType: "application/json; charset=utf-8",
    });
  if (error) throw error;
  return { size: bytes.byteLength };
}

export const RECORDINGS_BUCKET = "recordings";
export const RECORDING_MAX_SIZE = 20 * 1024 * 1024;
export const RECORDING_DOWNLOAD_URL_TTL_SECONDS = 60 * 60;
let recordingsBucketReady: Promise<void> | null = null;

async function ensureRecordingsBucket(): Promise<void> {
  if (!recordingsBucketReady) {
    recordingsBucketReady = (async () => {
      const storage = getSupabase().storage;
      const { data: buckets, error } = await storage.listBuckets();
      if (error) throw error;
      if (buckets.some((bucket) => bucket.name === RECORDINGS_BUCKET)) return;
      const { error: createError } = await storage.createBucket(
        RECORDINGS_BUCKET,
        {
          public: false,
          fileSizeLimit: RECORDING_MAX_SIZE,
          allowedMimeTypes: [
            "audio/webm",
            "audio/ogg",
            "audio/mp4",
            "audio/mpeg",
            "audio/wav",
            "audio/x-m4a",
            "audio/aac",
          ],
        },
      );
      if (createError && !/already exists/i.test(createError.message)) {
        throw createError;
      }
    })().catch((err) => {
      recordingsBucketReady = null;
      throw err;
    });
  }
  await recordingsBucketReady;
}

/** 生成学生录音的一次性签名上传地址（recordings 私有桶） */
export async function createRecordingUploadTarget(path: string): Promise<{
  signedUrl: string;
  token: string;
  path: string;
}> {
  await ensureRecordingsBucket();
  const { data, error } = await getSupabase()
    .storage.from(RECORDINGS_BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data) {
    throw error ?? new Error("生成录音上传地址失败");
  }
  return { signedUrl: data.signedUrl, token: data.token, path: data.path };
}

export async function recordingObjectExists(path: string): Promise<boolean> {
  if (!path) return false;
  const { data, error } = await getSupabase()
    .storage.from(RECORDINGS_BUCKET)
    .exists(path);
  if (error) throw error;
  return data;
}

export async function downloadRecordingObject(
  path: string,
): Promise<{ arrayBuffer: ArrayBuffer; contentType: string }> {
  const { data, error } = await getSupabase()
    .storage.from(RECORDINGS_BUCKET)
    .download(path);
  if (error || !data) {
    throw error ?? new Error("下载录音失败");
  }
  return {
    arrayBuffer: await data.arrayBuffer(),
    contentType: data.type || "application/octet-stream",
  };
}

export async function createRecordingDownloadUrl(
  path: string,
): Promise<string> {
  const { data, error } = await getSupabase()
    .storage.from(RECORDINGS_BUCKET)
    .createSignedUrl(path, RECORDING_DOWNLOAD_URL_TTL_SECONDS);
  if (error || !data) {
    throw error ?? new Error("生成录音播放地址失败");
  }
  return data.signedUrl;
}

export async function removeRecordingObject(path: string | null): Promise<void> {
  if (!path) return;
  await removeStorageObjects([{ bucket: RECORDINGS_BUCKET, path }]);
}

export const CLASS_BADGES_BUCKET = "class-badges";
let classBadgesBucketReady: Promise<void> | null = null;

async function ensureClassBadgesBucket(): Promise<void> {
  if (!classBadgesBucketReady) {
    classBadgesBucketReady = (async () => {
      const storage = getSupabase().storage;
      const { data: buckets, error } = await storage.listBuckets();
      if (error) throw error;
      if (buckets.some((bucket) => bucket.name === CLASS_BADGES_BUCKET)) return;
      const { error: createError } = await storage.createBucket(
        CLASS_BADGES_BUCKET,
        {
          public: true,
          fileSizeLimit: 2 * 1024 * 1024,
          allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
        },
      );
      if (createError && !/already exists/i.test(createError.message)) {
        throw createError;
      }
    })().catch((err) => {
      classBadgesBucketReady = null;
      throw err;
    });
  }
  await classBadgesBucketReady;
}

export async function uploadClassBadgeObject(input: {
  path: string;
  data: ArrayBuffer | Uint8Array;
  contentType: string;
}): Promise<string> {
  await ensureClassBadgesBucket();
  const { error } = await getSupabase()
    .storage.from(CLASS_BADGES_BUCKET)
    .upload(input.path, input.data, {
      upsert: true,
      contentType: input.contentType,
    });
  if (error) throw error;
  const { data } = getSupabase()
    .storage.from(CLASS_BADGES_BUCKET)
    .getPublicUrl(input.path);
  return data.publicUrl;
}

export async function removeClassBadgeByUrl(
  badgeUrl: string | null,
): Promise<void> {
  if (!badgeUrl) return;
  const match = badgeUrl.match(/\/object\/public\/class-badges\/(.+)$/);
  if (!match) return;
  const path = decodeURIComponent(match[1].split("?")[0]);
  await removeStorageObjects([{ bucket: CLASS_BADGES_BUCKET, path }]);
}

export const AVATARS_BUCKET = "avatars";
let avatarsBucketReady: Promise<void> | null = null;

async function ensureAvatarsBucket(): Promise<void> {
  if (!avatarsBucketReady) {
    avatarsBucketReady = (async () => {
      const storage = getSupabase().storage;
      const { data: buckets, error } = await storage.listBuckets();
      if (error) throw error;
      if (buckets.some((bucket) => bucket.name === AVATARS_BUCKET)) return;
      const { error: createError } = await storage.createBucket(
        AVATARS_BUCKET,
        {
          public: true,
          fileSizeLimit: 2 * 1024 * 1024,
          allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
        },
      );
      if (createError && !/already exists/i.test(createError.message)) {
        throw createError;
      }
    })().catch((err) => {
      avatarsBucketReady = null;
      throw err;
    });
  }
  await avatarsBucketReady;
}

export async function uploadAvatarObject(input: {
  path: string;
  data: ArrayBuffer | Uint8Array;
  contentType: string;
}): Promise<string> {
  await ensureAvatarsBucket();
  const { error } = await getSupabase()
    .storage.from(AVATARS_BUCKET)
    .upload(input.path, input.data, {
      upsert: true,
      contentType: input.contentType,
    });
  if (error) throw error;
  const { data } = getSupabase()
    .storage.from(AVATARS_BUCKET)
    .getPublicUrl(input.path);
  return data.publicUrl;
}

export async function removeAvatarObjectByUrl(
  avatarUrl: string | null,
): Promise<void> {
  if (!avatarUrl) return;
  const match = avatarUrl.match(/\/object\/public\/avatars\/(.+)$/);
  if (!match) return;
  const path = decodeURIComponent(match[1].split("?")[0]);
  await removeStorageObjects([{ bucket: AVATARS_BUCKET, path }]);
}

/** 批量清理 Storage 对象（按 bucket 分组），自动跳过空路径并去重 */
export async function removeStorageObjects(
  objects: { bucket: string; path: string | null }[],
): Promise<void> {
  const grouped = new Map<string, Set<string>>();
  for (const item of objects) {
    if (!item.path) continue;
    const bucket = item.bucket || MATERIALS_BUCKET;
    if (!grouped.has(bucket)) grouped.set(bucket, new Set());
    grouped.get(bucket)!.add(item.path);
  }

  for (const [bucket, paths] of grouped) {
    const { error } = await getSupabase()
      .storage.from(bucket)
      .remove(Array.from(paths));
    if (error) throw error;
  }
}
