import { NextResponse } from "next/server";
import { requireApiRoles } from "@/lib/api-auth";
import { isDbNotConfiguredError } from "@/lib/db";
import { getTopicWithQuestions } from "@/lib/learning";
import { isUuid } from "@/lib/materials";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireApiRoles(["student", "teacher", "admin"]);
  if ("response" in guard) return guard.response;

  const { id } = await params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: "主题 ID 不正确" }, { status: 400 });
  }

  try {
    const result = await getTopicWithQuestions(id);
    if (!result) {
      return NextResponse.json({ error: "主题不存在" }, { status: 404 });
    }
    return NextResponse.json(result);
  } catch (err) {
    if (isDbNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[topics id GET]", err);
    return NextResponse.json(
      { error: "服务器出错了，请稍后再试" },
      { status: 500 },
    );
  }
}
