import { NextResponse } from "next/server";
import { requireApiRoles } from "@/lib/api-auth";
import { isDbNotConfiguredError } from "@/lib/db";
import {
  PracticeSessionInputError,
  isTargetScore,
  saveCompletedPracticeSession,
} from "@/lib/practice/sessions";

const MAX_ITEMS = 100;

export async function POST(request: Request) {
  const guard = await requireApiRoles(["student", "teacher", "admin"]);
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
      { error: "目标分数只能是 6 / 6.5 / 7 / 8 / 9" },
      { status: 400 },
    );
  }
  if (
    !Array.isArray(payload.items) ||
    payload.items.length === 0 ||
    payload.items.length > MAX_ITEMS
  ) {
    return NextResponse.json(
      { error: "练习题目列表不正确" },
      { status: 400 },
    );
  }

  const items: { questionId: string; status: "pending" | "skipped" }[] = [];
  for (const raw of payload.items) {
    if (!raw || typeof raw !== "object") {
      return NextResponse.json({ error: "题目数据不正确" }, { status: 400 });
    }
    const item = raw as { question_id?: unknown; status?: unknown };
    if (typeof item.question_id !== "string") {
      return NextResponse.json({ error: "题目 ID 不正确" }, { status: 400 });
    }
    if (item.status !== "pending" && item.status !== "skipped") {
      return NextResponse.json(
        { error: "题目状态不正确" },
        { status: 400 },
      );
    }
    items.push({ questionId: item.question_id, status: item.status });
  }

  try {
    const result = await saveCompletedPracticeSession({
      studentId: guard.user.id,
      targetScore: payload.target_score,
      items,
    });
    return NextResponse.json(
      {
        ok: true,
        session_id: result.sessionId,
        total_questions: result.totalQuestions,
      },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof PracticeSessionInputError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    if (isDbNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[practice sessions POST]", err);
    return NextResponse.json(
      { error: "保存练习记录失败，请稍后再试" },
      { status: 500 },
    );
  }
}
