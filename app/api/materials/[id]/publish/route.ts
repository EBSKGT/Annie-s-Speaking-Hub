import { NextResponse } from "next/server";
import { requireApiRoles } from "@/lib/api-auth";
import { isDbNotConfiguredError } from "@/lib/db";
import {
  MaterialPublishError,
  publishMaterialDraft,
} from "@/lib/material-publish";
import { isUuid } from "@/lib/materials";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireApiRoles(["teacher", "admin"]);
  if ("response" in guard) return guard.response;

  const { id } = await params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: "材料 ID 不正确" }, { status: 400 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "请求格式不正确" }, { status: 400 });
  }

  if (body.draft === undefined || body.draft === null) {
    return NextResponse.json({ error: "缺少发布内容" }, { status: 400 });
  }

  try {
    const summary = await publishMaterialDraft({
      materialId: id,
      draftInput: body.draft,
      actorId: guard.user.id,
    });
    return NextResponse.json({ ok: true, ...summary });
  } catch (err) {
    if (err instanceof MaterialPublishError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (isDbNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[materials publish POST]", err);
    return NextResponse.json(
      { error: "发布失败，请稍后再试" },
      { status: 500 },
    );
  }
}
