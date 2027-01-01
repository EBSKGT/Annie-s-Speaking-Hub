import { NextResponse } from "next/server";
import { requireApiRoles } from "@/lib/api-auth";
import { isDbNotConfiguredError } from "@/lib/db";
import { listHandouts } from "@/lib/learning";
import { isUuid } from "@/lib/materials";

export async function GET(request: Request) {
  const guard = await requireApiRoles(["student", "teacher", "admin"]);
  if ("response" in guard) return guard.response;

  const { searchParams } = new URL(request.url);
  const topicId = searchParams.get("topic_id");
  const questionId = searchParams.get("question_id");

  if (topicId && !isUuid(topicId)) {
    return NextResponse.json({ error: "topic_id 参数不正确" }, { status: 400 });
  }
  if (questionId && !isUuid(questionId)) {
    return NextResponse.json(
      { error: "question_id 参数不正确" },
      { status: 400 },
    );
  }

  try {
    const handouts = await listHandouts({
      topic_id: topicId,
      question_id: questionId,
    });
    return NextResponse.json({ handouts });
  } catch (err) {
    if (isDbNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[handouts GET]", err);
    return NextResponse.json(
      { error: "服务器出错了，请稍后再试" },
      { status: 500 },
    );
  }
}
