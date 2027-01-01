import { NextResponse } from "next/server";
import { requireApiRoles } from "@/lib/api-auth";
import { handlePracticeApiError } from "@/lib/practice/api-errors";
import {
  abandonPracticeSession,
  completePracticeSession,
  getPracticeSessionDetail,
  updateSessionProgress,
} from "@/lib/practice/sessions";

const PRACTICE_ROLES = ["student", "teacher", "admin"] as const;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireApiRoles([...PRACTICE_ROLES]);
  if ("response" in guard) return guard.response;
  const { id } = await params;
  try {
    const detail = await getPracticeSessionDetail(id, guard.user.id);
    if (!detail) {
      return NextResponse.json(
        { error: "练习不存在或无权访问" },
        { status: 404 },
      );
    }
    return NextResponse.json(detail);
  } catch (err) {
    return handlePracticeApiError(err, "practice session GET");
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireApiRoles([...PRACTICE_ROLES]);
  if ("response" in guard) return guard.response;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "请求格式不正确" }, { status: 400 });
  }

  const { id } = await params;
  try {
    if (body.action === "progress") {
      const currentIndex = Number(body.current_index);
      if (!Number.isInteger(currentIndex) || currentIndex < 0) {
        return NextResponse.json(
          { error: "当前题号不正确" },
          { status: 400 },
        );
      }
      await updateSessionProgress({
        userId: guard.user.id,
        sessionId: id,
        currentIndex,
      });
      return NextResponse.json({ ok: true });
    }
    if (body.action === "complete") {
      await completePracticeSession({ userId: guard.user.id, sessionId: id });
      return NextResponse.json({ ok: true });
    }
    if (body.action === "abandon") {
      await abandonPracticeSession({ userId: guard.user.id, sessionId: id });
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "不支持的操作" }, { status: 400 });
  } catch (err) {
    return handlePracticeApiError(err, "practice session PATCH");
  }
}
