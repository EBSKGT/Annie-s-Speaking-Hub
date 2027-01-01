import { NextResponse } from "next/server";
import { requireApiRoles } from "@/lib/api-auth";
import { isDbNotConfiguredError } from "@/lib/db";
import { isValidTargetScore } from "@/lib/practice/types";
import { updateProfileTargetScore } from "@/lib/settings";

export async function PATCH(request: Request) {
  const guard = await requireApiRoles(["student", "admin"]);
  if ("response" in guard) return guard.response;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "请求格式不正确" }, { status: 400 });
  }

  if (!isValidTargetScore(body.target_score)) {
    return NextResponse.json(
      { error: "目标分数需为 0–9 之间、步长 0.5 的数值" },
      { status: 400 },
    );
  }

  try {
    await updateProfileTargetScore({
      userId: guard.user.id,
      targetScore: body.target_score,
    });
    return NextResponse.json({ ok: true, target_score: body.target_score });
  } catch (err) {
    if (isDbNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[settings target-score PATCH]", err);
    return NextResponse.json(
      { error: "保存目标分数失败，请稍后再试" },
      { status: 500 },
    );
  }
}
