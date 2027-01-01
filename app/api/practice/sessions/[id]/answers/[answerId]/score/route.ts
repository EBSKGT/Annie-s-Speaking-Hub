import { NextResponse } from "next/server";
import { requireApiRoles } from "@/lib/api-auth";
import { handlePracticeApiError } from "@/lib/practice/api-errors";
import { PracticeScoreError, aiScoreSpeakingAnswer } from "@/lib/practice/scoring";
import {
  beginAnswerScoring,
  completeAnswerScoring,
  failAnswerScoring,
} from "@/lib/practice/sessions";

const PRACTICE_ROLES = ["student", "teacher", "admin"] as const;

/** AI 评分（纯文本）：要求口语稿已确认；发音固定待接入音频评测 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string; answerId: string }> },
) {
  const guard = await requireApiRoles([...PRACTICE_ROLES]);
  if ("response" in guard) return guard.response;
  const { id, answerId } = await params;

  let context: Awaited<ReturnType<typeof beginAnswerScoring>>;
  try {
    context = await beginAnswerScoring({
      userId: guard.user.id,
      sessionId: id,
      answerId,
    });
  } catch (err) {
    return handlePracticeApiError(err, "practice answer score");
  }

  try {
    const score = await aiScoreSpeakingAnswer({
      questionText: context.promptSnapshot,
      transcript: context.transcript,
      targetScore: context.targetScore,
    });
    const answer = await completeAnswerScoring({
      userId: guard.user.id,
      sessionId: id,
      answerId,
      score,
      overallBand: score.overall ?? 0,
    });
    return NextResponse.json({ ok: true, answer });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "AI 评分失败，请稍后重试";
    await failAnswerScoring({
      sessionId: id,
      answerId,
      message,
    }).catch(() => {});
    if (err instanceof PracticeScoreError) {
      return handlePracticeApiError(err, "practice answer score");
    }
    return handlePracticeApiError(
      new PracticeScoreError(message, 502),
      "practice answer score",
    );
  }
}
