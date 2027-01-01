import { NextResponse } from "next/server";
import { requireApiRoles } from "@/lib/api-auth";
import { handlePracticeApiError } from "@/lib/practice/api-errors";
import {
  PracticeSessionError,
  createPracticeSession,
  getLatestDraftSummary,
  isTargetScore,
} from "@/lib/practice/sessions";

const MAX_ITEMS = 100;
const PRACTICE_ROLES = ["student", "teacher", "admin"] as const;

/** 查询当前用户最近的未完成 P1 练习草稿 */
export async function GET() {
  const guard = await requireApiRoles([...PRACTICE_ROLES]);
  if ("response" in guard) return guard.response;

  try {
    const draft = await getLatestDraftSummary(guard.user.id);
    return NextResponse.json({ draft });
  } catch (err) {
    return handlePracticeApiError(err, "practice sessions GET");
  }
}

/** 开始练习：创建 in_progress 场次与逐题作答记录，返回 session_id */
export async function POST(request: Request) {
  const guard = await requireApiRoles([...PRACTICE_ROLES]);
  if ("response" in guard) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "请求格式不正确" }, { status: 400 });
  }
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "请求格式不正确" }, { status: 400 });
  }
  const payload = body as {
    part?: unknown;
    target_score?: unknown;
    items?: unknown;
  };

  if (payload.part !== 1) {
    return NextResponse.json({ error: "当前仅开放 P1 练习" }, { status: 400 });
  }
  if (!isTargetScore(payload.target_score)) {
    return NextResponse.json(
      { error: "目标分数需为 0–9 之间、步长 0.5 的数值" },
      { status: 400 },
    );
  }
  if (
    !Array.isArray(payload.items) ||
    payload.items.length === 0 ||
    payload.items.length > MAX_ITEMS
  ) {
    return NextResponse.json({ error: "练习题目列表不正确" }, { status: 400 });
  }

  const questionIds: string[] = [];
  for (const raw of payload.items) {
    if (!raw || typeof raw !== "object") {
      return NextResponse.json({ error: "题目数据不正确" }, { status: 400 });
    }
    const item = raw as { question_id?: unknown };
    if (typeof item.question_id !== "string") {
      return NextResponse.json({ error: "题目 ID 不正确" }, { status: 400 });
    }
    questionIds.push(item.question_id);
  }

  try {
    const result = await createPracticeSession({
      studentId: guard.user.id,
      targetScore: payload.target_score,
      questionIds,
    });
    return NextResponse.json(
      {
        ok: true,
        session_id: result.sessionId,
        total_questions: questionIds.length,
      },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof PracticeSessionError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return handlePracticeApiError(err, "practice sessions POST");
  }
}
