import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requireApiRoles } from "@/lib/api-auth";
import { getFileExtension, validateMaterialFile } from "@/lib/material-rules";
import {
  createMaterialUploadTarget,
  isStorageNotConfiguredError,
} from "@/lib/supabase/storage";

export async function POST(request: Request) {
  const guard = await requireApiRoles(["teacher", "admin"]);
  if ("response" in guard) return guard.response;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "请求格式不正确" }, { status: 400 });
  }

  const filename =
    typeof body.filename === "string" ? body.filename.trim() : "";
  const size = typeof body.size === "number" ? body.size : Number(body.size);

  const fileError = validateMaterialFile({ filename, size });
  if (fileError) {
    return NextResponse.json({ error: fileError }, { status: 400 });
  }

  const ext = getFileExtension(filename);
  const storagePath = `${guard.user.id}/${randomUUID()}.${ext}`;

  try {
    const target = await createMaterialUploadTarget(storagePath);
    return NextResponse.json({
      storagePath: target.path,
      signedUrl: target.signedUrl,
      token: target.token,
    });
  } catch (err) {
    if (isStorageNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[materials/upload-url]", err);
    return NextResponse.json(
      { error: "生成上传地址失败，请稍后再试" },
      { status: 500 },
    );
  }
}
