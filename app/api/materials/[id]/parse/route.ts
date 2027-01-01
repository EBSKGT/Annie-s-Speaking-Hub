import { NextResponse } from "next/server";
import { AiConfigError } from "@/lib/ai/config";
import { AiRequestError } from "@/lib/ai/client";
import { AiParseError } from "@/lib/ai/parse-material";
import { requireApiRoles } from "@/lib/api-auth";
import { isDbNotConfiguredError } from "@/lib/db";
import { MaterialParseError, parseMaterialForUser } from "@/lib/material-parsing";
import { isUuid } from "@/lib/materials";
import { MaterialExtractError } from "@/lib/materials-extract";
import { isStorageNotConfiguredError } from "@/lib/supabase/storage";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireApiRoles(["teacher", "admin"]);
  if ("response" in guard) return guard.response;

  const { id } = await params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: "材料 ID 不正确" }, { status: 400 });
  }

  try {
    const result = await parseMaterialForUser({
      materialId: id,
      actorId: guard.user.id,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof MaterialParseError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof AiConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    if (
      err instanceof MaterialExtractError ||
      err instanceof AiRequestError ||
      err instanceof AiParseError
    ) {
      return NextResponse.json({ error: err.message }, { status: 422 });
    }
    if (isStorageNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    if (isDbNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[materials parse POST]", err);
    return NextResponse.json(
      { error: "解析失败，请稍后再试" },
      { status: 500 },
    );
  }
}
