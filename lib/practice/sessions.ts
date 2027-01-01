import "server-only";
import { getDb } from "../db";
import { isUuid } from "../materials";
import { TARGET_SCORES, type TargetScore } from "./types";

export function isTargetScore(value: unknown): value is TargetScore {
  return (
    typeof value === "number" &&
    (TARGET_SCORES as number[]).includes(value)
  );
}

export class PracticeSessionInputError extends Error {}

export async function saveCompletedPracticeSession(input: {
  studentId: number;
  targetScore: TargetScore;
  items: { questionId: string; status: "pending" | "skipped" }[];
}): Promise<{ sessionId: string; totalQuestions: number }> {
  const { studentId, targetScore, items } = input;
  if (items.length === 0) {
    throw new PracticeSessionInputError("至少需要一道题目");
  }
  const questionIds = items.map((item) => item.questionId);
  if (questionIds.some((id) => !isUuid(id))) {
    throw new PracticeSessionInputError("题目 ID 不正确");
  }
  if (new Set(questionIds).size !== questionIds.length) {
    throw new PracticeSessionInputError("题目不能重复");
  }

  const db = await getDb();
  return db.begin(async (tx) => {
    const questionRows = await tx<{ id: string; question_text: string }[]>`
      SELECT q.id, btrim(q.question_text) AS question_text
      FROM questions q
      JOIN topics t ON t.id = q.topic_id
      WHERE q.id = ANY(${questionIds}::uuid[])
        AND t.part = 1
        AND q.question_text IS NOT NULL
        AND btrim(q.question_text) <> ''
    `;
    const questionMap = new Map(
      questionRows.map((row) => [row.id, row.question_text]),
    );
    if (questionMap.size !== items.length) {
      throw new PracticeSessionInputError("存在无效或不属于 P1 的题目");
    }

    const sessionRows = await tx<{ id: string }[]>`
      INSERT INTO practice_sessions (
        student_id, part, mode, status, total_questions,
        selected_question_ids, target_score, last_activity_at, completed_at, extra
      )
      VALUES (
        ${studentId}, 1, 'free', 'completed', ${items.length},
        ${questionIds}::uuid[], ${targetScore}, now(), now(),
        ${tx.json({ source: "practice_p1_skeleton" })}
      )
      RETURNING id
    `;
    const sessionId = sessionRows[0].id;

    for (let position = 0; position < items.length; position += 1) {
      const item = items[position];
      const promptSnapshot = questionMap.get(item.questionId)!;
      await tx`
        INSERT INTO practice_answers (
          session_id, question_id, position, prompt_snapshot, status,
          scoring_status, extra
        )
        VALUES (
          ${sessionId}, ${item.questionId}, ${position}, ${promptSnapshot},
          ${item.status}, 'pending', ${tx.json({ ui_skeleton: true })}
        )
      `;
    }

    return { sessionId, totalQuestions: items.length };
  });
}
