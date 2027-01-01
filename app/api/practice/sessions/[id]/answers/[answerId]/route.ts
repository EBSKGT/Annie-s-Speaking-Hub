import { NextResponse } from "next/server";
import { requireApiRoles } from "@/lib/api-auth";
import { handlePracticeApiError } from "@/lib/practice/api-errors";
import { skipAnswer, updateAnswerTranscript } from "@/lib/practice/sessions";

const PRACTICE_ROLES = ["student", "teacher", "admin"] as const;

/** 更新口语稿（保存草稿/确认）或跳过本题 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string; answerId: string }> },
) {
  const guard = await requireApiRoles([...PRACTICE_ROLES]);
  if ("response" in guard) return guard.response;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "请求格式不正确" }, { status: 400 });
  }
  const { id, answerId } = await params;

  try {
    if (body.action === "skip") {
      const answer = await skipAnswer({
        userId: guard.user.id,
        sessionId: id,
        answerId,
      });
      return NextResponse.json({ ok: true, answer });
    }

    if (typeof body.transcript_final !== "string") {
      return NextResponse.json({ error: "口语稿内容不正确" }, { status: 400 });
    }
    if (body.confirm !== undefined && typeof body.confirm !== "boolean") {
      return NextResponse.json({ error: "确认状态不正确" }, { status: 400 });
    }
    const answer = await updateAnswerTranscript({
      userId: guard.user.id,
      sessionId: id,
      answerId,
      text: body.transcript_final,
      confirm: body.confirm === true,
    });
    return NextResponse.json({ ok: true, answer });
  } catch (err) {
    return handlePracticeApiError(err, "practice answer PATCH");
  }
}
