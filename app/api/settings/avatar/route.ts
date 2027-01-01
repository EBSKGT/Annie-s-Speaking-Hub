import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requireApiRoles } from "@/lib/api-auth";
import { isDbNotConfiguredError } from "@/lib/db";
import {
  AVATAR_MIME_EXT,
  validateAvatarFile,
} from "@/lib/profile-rules";
import {
  getProfileEmailBinding,
  updateProfileAvatarUrl,
} from "@/lib/settings";
import {
  isStorageNotConfiguredError,
  removeAvatarObjectByUrl,
  uploadAvatarObject,
} from "@/lib/supabase/storage";

export async function POST(request: Request) {
  const guard = await requireApiRoles(["student", "teacher", "admin"]);
  if ("response" in guard) return guard.response;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "请求格式不正确" }, { status: 400 });
  }
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "请选择要上传的头像图片" }, { status: 400 });
  }
  const fileError = validateAvatarFile({ type: file.type, size: file.size });
  if (fileError) {
    return NextResponse.json({ error: fileError }, { status: 400 });
  }

  try {
    const existing = await getProfileEmailBinding(guard.user.id);
    const ext = AVATAR_MIME_EXT[file.type];
    const path = `${guard.user.id}/${randomUUID()}.${ext}`;
    const avatarUrl = await uploadAvatarObject({
      path,
      data: await file.arrayBuffer(),
      contentType: file.type,
    });
    await updateProfileAvatarUrl({ userId: guard.user.id, avatarUrl });
    if (existing?.avatar_url) {
      await removeAvatarObjectByUrl(existing.avatar_url).catch(() => {});
    }
    return NextResponse.json({ ok: true, avatar_url: avatarUrl });
  } catch (err) {
    if (isStorageNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    if (isDbNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[settings avatar POST]", err);
    return NextResponse.json(
      { error: "上传头像失败，请稍后再试" },
      { status: 500 },
    );
  }
}
