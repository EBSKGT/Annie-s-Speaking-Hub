import { getDb } from "../db.ts";
import { isUuid } from "../materials.ts";
import {
  createRecordingDownloadUrl,
  removeRecordingObject,
} from "../supabase/storage.ts";
import {
  isValidTargetScore,
  type PracticeAnswerDetail,
  type PracticeAnswerStatus,
  type PracticeDraftSummary,
  type PracticeHistoryItem,
  type PracticeScoringStatus,
  type PracticeSessionDetail,
  type PracticeSessionInfo,
  type PracticeSessionStatus,
  type SpeakingScore,
  type TargetScore,
} from "./types.ts";

export function isTargetScore(value: unknown): value is TargetScore {
  return isValidTargetScore(value);
}

export class PracticeSessionError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "PracticeSessionError";
    this.status = status;
  }
}

type SessionRow = {
  id: string;
  student_id: number;
  part: number;
  mode: "free" | "assignment";
  assignment_id: string | null;
  assignment_title: string | null;
  assignment_direction: string | null;
  status: PracticeSessionStatus;
  total_questions: number;
  selected_question_ids: string[];
  target_score: number;
  started_at: Date | string;
  last_activity_at: Date | string;
  completed_at: Date | string | null;
  extra: unknown;
};

type SessionSelectRow = Omit<SessionRow, "student_id" | "assignment_id" | "assignment_title" | "assignment_direction"> & {
  student_id: number;
  assignment_id: string | null;
  assignment_title: string | null;
  assignment_direction: string | null;
};

type AnswerRow = {
  id: string;
  session_id: string;
  question_id: string | null;
  position: number;
  prompt_snapshot: string;
  topic_title: string;
  status: PracticeAnswerStatus;
  audio_path: string | null;
  audio_mime: string | null;
  audio_duration_ms: number | null;
  audio_size_bytes: number | null;
  transcript_raw: string | null;
  transcript_final: string | null;
  transcript_confirmed: boolean;
  scoring_status: PracticeScoringStatus;
  scoring_error: string | null;
  score: unknown;
  overall_band: number | null;
  target_score: number | null;
  updated_at: Date | string;
};

function toIso(value: Date | string | null): string | null {
  if (value === null) return null;
  if (value instanceof Date) return value.toISOString();
  return new Date(value).toISOString();
}

function parseScore(value: unknown): SpeakingScore | null {
  if (!value || typeof value !== "object") return null;
  return value as SpeakingScore;
}

function extractCurrentIndex(extra: unknown, totalQuestions: number): number {
  const record =
    extra && typeof extra === "object"
      ? (extra as Record<string, unknown>)
      : {};
  const raw = Number(record.current_index);
  const max = Math.max(0, totalQuestions - 1);
  if (!Number.isInteger(raw) || raw < 0) return 0;
  return Math.min(raw, max);
}

function mapSession(row: SessionSelectRow): PracticeSessionInfo {
  const targetScore = isValidTargetScore(row.target_score)
    ? row.target_score
    : 6.5;
  return {
    id: row.id,
    status: row.status,
    part: row.part === 2 ? 2 : row.part === 3 ? 3 : 1,
    mode: row.mode === "assignment" ? "assignment" : "free",
    assignment_id: row.assignment_id ?? null,
    assignment_title: row.assignment_title ?? null,
    assignment_direction: row.assignment_direction ?? null,
    target_score: targetScore,
    total_questions: row.total_questions,
    current_index: extractCurrentIndex(row.extra, row.total_questions),
    selected_question_ids: row.selected_question_ids ?? [],
    started_at: toIso(row.started_at) ?? "",
    last_activity_at: toIso(row.last_activity_at) ?? "",
    completed_at: toIso(row.completed_at),
  };
}

async function withAudioUrl(row: AnswerRow): Promise<PracticeAnswerDetail> {
  let audioUrl: string | null = null;
  if (row.audio_path) {
    try {
      audioUrl = await createRecordingDownloadUrl(row.audio_path);
    } catch {
      audioUrl = null;
    }
  }
  return {
    id: row.id,
    session_id: row.session_id,
    question_id: row.question_id,
    position: row.position,
    prompt_snapshot: row.prompt_snapshot,
    topic_title: row.topic_title ?? "",
    status: row.status,
    audio_path: row.audio_path,
    audio_url: audioUrl,
    audio_mime: row.audio_mime,
    audio_duration_ms:
      row.audio_duration_ms === null ? null : Number(row.audio_duration_ms),
    audio_size_bytes:
      row.audio_size_bytes === null ? null : Number(row.audio_size_bytes),
    transcript_raw: row.transcript_raw,
    transcript_final: row.transcript_final,
    transcript_confirmed: Boolean(row.transcript_confirmed),
    scoring_status: row.scoring_status,
    scoring_error: row.scoring_error,
    score: parseScore(row.score),
    overall_band:
      row.overall_band === null ? null : Number(row.overall_band),
    target_score: row.target_score === null ? null : Number(row.target_score),
    updated_at: toIso(row.updated_at) ?? "",
  };
}

/** 创建进行中的自由练习场次（草稿）：part=1 为 P1，part=2/3 统一按 P2+P3 合并场次存储；同时放弃同类型旧草稿 */
export async function createPracticeSession(input: {
  studentId: number;
  targetScore: TargetScore;
  questionIds: string[];
  part?: 1 | 2 | 3;
}): Promise<{ sessionId: string }> {
  const { studentId, targetScore, questionIds } = input;
  const requestedPart = input.part === 2 || input.part === 3 ? 2 : 1;
  const allowedParts = requestedPart === 1 ? [1] : [2, 3];
  const partLabel = requestedPart === 1 ? "P1" : "P2+P3";
  if (questionIds.length === 0 || questionIds.length > 100) {
    throw new PracticeSessionError("练习题目数量不正确");
  }
  if (questionIds.some((id) => !isUuid(id))) {
    throw new PracticeSessionError("题目 ID 不正确");
  }
  if (new Set(questionIds).size !== questionIds.length) {
    throw new PracticeSessionError("题目不能重复");
  }

  const db = await getDb();
  return db.begin(async (tx) => {
    const questionRows = await tx<{ id: string; question_text: string }[]>`
      SELECT q.id, btrim(q.question_text) AS question_text
      FROM questions q
      JOIN topics t ON t.id = q.topic_id
      WHERE q.id = ANY(${questionIds}::uuid[])
        AND t.part = ANY(${allowedParts}::int[])
        AND q.question_text IS NOT NULL
        AND btrim(q.question_text) <> ''
    `;
    const questionMap = new Map(
      questionRows.map((row) => [row.id, row.question_text]),
    );
    if (questionMap.size !== questionIds.length) {
      throw new PracticeSessionError(`存在无效或不属于 ${partLabel} 的题目`);
    }

    await tx`
      UPDATE practice_sessions
      SET status = 'abandoned', last_activity_at = now(), updated_at = now()
      WHERE student_id = ${studentId}
        AND part = ${requestedPart}
        AND mode = 'free'
        AND status = 'in_progress'
    `;

    const sessionRows = await tx<{ id: string }[]>`
      INSERT INTO practice_sessions (
        student_id, part, mode, status, total_questions,
        selected_question_ids, target_score, last_activity_at, extra
      )
      VALUES (
        ${studentId}, ${requestedPart}, 'free', 'in_progress', ${questionIds.length},
        ${questionIds}::uuid[], ${targetScore}, now(),
        ${tx.json({
          source: requestedPart === 1 ? "practice_p1_session" : "practice_p2p3_session",
          current_index: 0,
        })}
      )
      RETURNING id
    `;
    const sessionId = sessionRows[0].id;

    for (let position = 0; position < questionIds.length; position += 1) {
      const questionId = questionIds[position];
      const promptSnapshot = questionMap.get(questionId)!;
      await tx`
        INSERT INTO practice_answers (
          session_id, question_id, position, prompt_snapshot, status,
          scoring_status, target_score
        )
        VALUES (
          ${sessionId}, ${questionId}, ${position}, ${promptSnapshot},
          'pending', 'pending', ${targetScore}
        )
      `;
    }

    return { sessionId };
  });
}

type AssignmentStartRow = {
  id: string;
  class_id: string;
  title: string;
  part: number;
  direction: string;
  status: string;
  due_at: Date | string | null;
  question_ids: string[];
  total_questions: number;
  profile_target_score: number | null;
};

/**
 * 作业作答：服务端按老师布置的固定题目创建会话（复用 practice_sessions/practice_answers）。
 * 同一作业存在进行中的草稿时直接返回该草稿，便于学生继续作答。
 */
export async function createAssignmentSession(input: {
  studentId: number;
  assignmentId: string;
  targetScore?: TargetScore;
}): Promise<{ sessionId: string }> {
  if (!isUuid(input.assignmentId)) {
    throw new PracticeSessionError("作业不存在", 404);
  }
  const db = await getDb();
  return db.begin(async (tx) => {
    const assignmentRows = await tx<AssignmentStartRow[]>`
      SELECT a.id, a.class_id, a.title, a.part, a.direction, a.status,
             a.due_at, a.question_ids, a.total_questions,
             p.target_score::float8 AS profile_target_score
      FROM assignments a
      JOIN class_members cm
        ON cm.class_id = a.class_id
       AND cm.student_id = ${input.studentId}
      JOIN profiles p ON p.id = ${input.studentId}
      WHERE a.id = ${input.assignmentId}
        AND a.status = 'published'
      LIMIT 1
    `;
    const assignment = assignmentRows[0];
    if (!assignment) {
      throw new PracticeSessionError("作业不存在或你未加入该班级", 404);
    }
    if (
      assignment.due_at &&
      new Date(assignment.due_at).getTime() < Date.now()
    ) {
      throw new PracticeSessionError("作业已截止，无法开始作答", 409);
    }

    const existingRows = await tx<{ id: string }[]>`
      SELECT id FROM practice_sessions
      WHERE student_id = ${input.studentId}
        AND assignment_id = ${input.assignmentId}
        AND status = 'in_progress'
      ORDER BY last_activity_at DESC
      LIMIT 1
    `;
    if (existingRows[0]) {
      return { sessionId: existingRows[0].id };
    }

    let questionIds = Array.isArray(assignment.question_ids)
      ? assignment.question_ids
      : [];
    if (questionIds.length === 0) {
      const linkRows = await tx<{ question_id: string }[]>`
        SELECT question_id FROM assignment_questions
        WHERE assignment_id = ${input.assignmentId}
        ORDER BY order_index ASC
      `;
      questionIds = linkRows.map((row) => row.question_id);
    }
    if (questionIds.length === 0) {
      throw new PracticeSessionError("作业暂无可用题目，请联系老师", 409);
    }

    const questionRows = await tx<{ id: string; question_text: string }[]>`
      SELECT q.id, btrim(q.question_text) AS question_text
      FROM questions q
      WHERE q.id = ANY(${questionIds}::uuid[])
        AND q.question_text IS NOT NULL
        AND btrim(q.question_text) <> ''
    `;
    const questionMap = new Map(
      questionRows.map((row) => [row.id, row.question_text]),
    );
    const orderedIds = questionIds.filter((id) => questionMap.has(id));
    if (orderedIds.length === 0) {
      throw new PracticeSessionError("作业题目无效，请联系老师", 409);
    }

    const profileScore = assignment.profile_target_score;
    const targetScore: TargetScore = isValidTargetScore(input.targetScore)
      ? input.targetScore
      : typeof profileScore === "number" && isValidTargetScore(profileScore)
        ? profileScore
        : 6.5;

    await tx`
      UPDATE practice_sessions
      SET status = 'abandoned', last_activity_at = now(), updated_at = now()
      WHERE student_id = ${input.studentId}
        AND assignment_id = ${input.assignmentId}
        AND status = 'in_progress'
    `;

    const sessionRows = await tx<{ id: string }[]>`
      INSERT INTO practice_sessions (
        student_id, assignment_id, part, mode, status, total_questions,
        selected_question_ids, target_score, last_activity_at, extra
      )
      VALUES (
        ${input.studentId}, ${input.assignmentId}, ${assignment.part === 2 ? 2 : assignment.part === 3 ? 3 : 1},
        'assignment', 'in_progress', ${orderedIds.length},
        ${orderedIds}::uuid[], ${targetScore}, now(),
        ${tx.json({
          source: "assignment_session",
          current_index: 0,
          assignment_title: assignment.title,
          direction: assignment.direction,
        })}
      )
      RETURNING id
    `;
    const sessionId = sessionRows[0].id;

    for (let position = 0; position < orderedIds.length; position += 1) {
      const questionId = orderedIds[position];
      const promptSnapshot = questionMap.get(questionId)!;
      await tx`
        INSERT INTO practice_answers (
          session_id, question_id, position, prompt_snapshot, status,
          scoring_status, target_score
        )
        VALUES (
          ${sessionId}, ${questionId}, ${position}, ${promptSnapshot},
          'pending', 'pending', ${targetScore}
        )
      `;
    }

    return { sessionId };
  });
}

async function loadSessionDetail(
  sessionId: string,
  studentId: number,
): Promise<PracticeSessionDetail | null> {
  if (!isUuid(sessionId)) return null;
  const db = await getDb();
  const sessionRows = await db<SessionSelectRow[]>`
    SELECT s.id, s.student_id, s.part, s.mode, s.assignment_id,
           a.title AS assignment_title, a.direction AS assignment_direction,
           s.status, s.total_questions, s.selected_question_ids,
           s.target_score::float8 AS target_score,
           s.started_at, s.last_activity_at, s.completed_at, s.extra
    FROM practice_sessions s
    LEFT JOIN assignments a ON a.id = s.assignment_id
    WHERE s.id = ${sessionId} AND s.student_id = ${studentId}
    LIMIT 1
  `;
  const sessionRow = sessionRows[0];
  if (!sessionRow) return null;

  const answerRows = await db<AnswerRow[]>`
    SELECT a.id, a.session_id, a.question_id, a.position, a.prompt_snapshot,
           COALESCE(t.title, '') AS topic_title,
           a.status, a.audio_path, a.audio_mime,
           a.audio_duration_ms,
           a.audio_size_bytes::float8 AS audio_size_bytes,
           a.transcript_raw, a.transcript_final, a.transcript_confirmed,
           a.scoring_status, a.scoring_error, a.score,
           a.overall_band::float8 AS overall_band,
           a.target_score::float8 AS target_score,
           a.updated_at
    FROM practice_answers a
    LEFT JOIN questions q ON q.id = a.question_id
    LEFT JOIN topics t ON t.id = q.topic_id
    WHERE a.session_id = ${sessionId}
    ORDER BY a.position ASC
  `;
  const answers = await Promise.all(answerRows.map((row) => withAudioUrl(row)));

  return {
    session: mapSession(sessionRow),
    answers,
  };
}

export async function getPracticeSessionDetail(
  sessionId: string,
  userId: number,
): Promise<PracticeSessionDetail | null> {
  return loadSessionDetail(sessionId, userId);
}

/** 老师/管理员查看学生作答详情时使用（权限由调用方校验班级归属） */
export async function getPracticeSessionDetailForStudent(
  sessionId: string,
  studentId: number,
): Promise<PracticeSessionDetail | null> {
  return loadSessionDetail(sessionId, studentId);
}

export async function getLatestDraftSummary(
  userId: number,
  part: 1 | 2 | 3 = 1,
): Promise<PracticeDraftSummary | null> {
  const draftPart = part === 2 || part === 3 ? 2 : 1;
  const db = await getDb();
  const rows = await db<
    {
      id: string;
      total_questions: number;
      target_score: number;
      answered_count: number;
      last_activity_at: Date | string;
      extra: unknown;
    }[]
  >`
    SELECT s.id, s.total_questions, s.target_score::float8 AS target_score,
           COALESCE((
             SELECT COUNT(*)::int
             FROM practice_answers a
             WHERE a.session_id = s.id
               AND a.status IN ('recorded', 'transcribed', 'scored')
           ), 0) AS answered_count,
           s.last_activity_at, s.extra
    FROM practice_sessions s
    WHERE s.student_id = ${userId}
      AND s.part = ${draftPart}
      AND s.mode = 'free'
      AND s.status = 'in_progress'
    ORDER BY s.last_activity_at DESC
    LIMIT 1
  `;
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    total_questions: row.total_questions,
    current_index: extractCurrentIndex(row.extra, row.total_questions),
    answered_count: Number(row.answered_count),
    target_score:
      typeof row.target_score === "number" ? row.target_score : 6.5,
    last_activity_at: toIso(row.last_activity_at) ?? "",
  };
}

/** 已完成做题记录（含自由练习与作业作答） */
export async function listPracticeHistory(
  userId: number,
): Promise<PracticeHistoryItem[]> {
  const db = await getDb();
  const rows = await db<
    {
      id: string;
      mode: string;
      assignment_id: string | null;
      assignment_title: string | null;
      direction: string | null;
      target_score: number;
      total_questions: number;
      started_at: Date | string;
      completed_at: Date | string | null;
      answered_count: number;
      scored_count: number;
      average_band: number | null;
      topic_titles: string[] | null;
    }[]
  >`
    SELECT s.id, s.mode, s.assignment_id,
           a.title AS assignment_title,
           a.direction,
           s.target_score::float8 AS target_score,
           s.total_questions,
           s.started_at, s.completed_at,
           COALESCE((
             SELECT COUNT(*)::int FROM practice_answers pa
             WHERE pa.session_id = s.id
               AND pa.status IN ('recorded', 'transcribed', 'scored')
           ), 0) AS answered_count,
           COALESCE((
             SELECT COUNT(*)::int FROM practice_answers pa
             WHERE pa.session_id = s.id AND pa.score IS NOT NULL
           ), 0) AS scored_count,
           (
             SELECT round(AVG(pa.overall_band)::numeric, 1)::float8
             FROM practice_answers pa
             WHERE pa.session_id = s.id AND pa.overall_band IS NOT NULL
           ) AS average_band,
           (
             SELECT array_agg(DISTINCT t.title)
             FROM practice_answers pa
             JOIN questions q ON q.id = pa.question_id
             JOIN topics t ON t.id = q.topic_id
             WHERE pa.session_id = s.id
           ) AS topic_titles
    FROM practice_sessions s
    LEFT JOIN assignments a ON a.id = s.assignment_id
    WHERE s.student_id = ${userId}
      AND s.status = 'completed'
    ORDER BY COALESCE(s.completed_at, s.updated_at) DESC
    LIMIT 200
  `;
  return rows.map((row) => ({
    id: row.id,
    mode: row.mode === "assignment" ? "assignment" : "free",
    assignment_id: row.assignment_id,
    assignment_title: row.assignment_title,
    direction: row.direction,
    target_score:
      typeof row.target_score === "number" ? row.target_score : 6.5,
    total_questions: row.total_questions,
    started_at: toIso(row.started_at) ?? "",
    completed_at: toIso(row.completed_at),
    answered_count: Number(row.answered_count),
    scored_count: Number(row.scored_count),
    average_band:
      row.average_band === null || row.average_band === undefined
        ? null
        : Number(row.average_band),
    topic_titles: Array.isArray(row.topic_titles)
      ? row.topic_titles.filter((title): title is string => Boolean(title))
      : [],
  }));
}

async function requireOwnedSession(
  userId: number,
  sessionId: string,
): Promise<SessionRow> {
  if (!isUuid(sessionId)) {
    throw new PracticeSessionError("练习不存在", 404);
  }
  const db = await getDb();
  const rows = await db<SessionSelectRow[]>`
    SELECT s.id, s.student_id, s.part, s.mode, s.assignment_id,
           a.title AS assignment_title, a.direction AS assignment_direction,
           s.status, s.total_questions, s.selected_question_ids,
           s.target_score::float8 AS target_score,
           s.started_at, s.last_activity_at, s.completed_at, s.extra
    FROM practice_sessions s
    LEFT JOIN assignments a ON a.id = s.assignment_id
    WHERE s.id = ${sessionId} AND s.student_id = ${userId}
    LIMIT 1
  `;
  const row = rows[0];
  if (!row) throw new PracticeSessionError("练习不存在或无权访问", 404);
  return row as unknown as SessionRow;
}

export async function updateSessionProgress(input: {
  userId: number;
  sessionId: string;
  currentIndex: number;
}): Promise<void> {
  const session = await requireOwnedSession(input.userId, input.sessionId);
  if (session.status !== "in_progress") {
    return;
  }
  const total = Math.max(0, session.total_questions);
  const index = Math.min(
    Math.max(0, Math.floor(input.currentIndex)),
    Math.max(0, total - 1),
  );
  const db = await getDb();
  await db`
    UPDATE practice_sessions
    SET extra = extra || ${db.json({ current_index: index })}::jsonb,
        last_activity_at = now(),
        updated_at = now()
    WHERE id = ${session.id} AND student_id = ${input.userId}
  `;
}

export async function completePracticeSession(input: {
  userId: number;
  sessionId: string;
}): Promise<void> {
  const session = await requireOwnedSession(input.userId, input.sessionId);
  if (session.status === "abandoned") {
    throw new PracticeSessionError("该练习已放弃，无法完成", 409);
  }
  const db = await getDb();
  await db.begin(async (tx) => {
    await tx`
      UPDATE practice_sessions
      SET status = 'completed',
          completed_at = COALESCE(completed_at, now()),
          last_activity_at = now(),
          updated_at = now()
      WHERE id = ${session.id} AND student_id = ${input.userId}
    `;
    if (session.assignment_id) {
      await tx`
        INSERT INTO assignment_submissions (
          assignment_id, student_id, session_id, status, submitted_at, updated_at
        )
        VALUES (
          ${session.assignment_id}, ${input.userId}, ${session.id},
          'submitted', now(), now()
        )
        ON CONFLICT (assignment_id, student_id) DO UPDATE SET
          session_id = EXCLUDED.session_id,
          status = 'submitted',
          submitted_at = now(),
          updated_at = now()
      `;
    }
  });
}

export async function abandonPracticeSession(input: {
  userId: number;
  sessionId: string;
}): Promise<void> {
  const session = await requireOwnedSession(input.userId, input.sessionId);
  if (session.status === "completed") {
    throw new PracticeSessionError("已完成的练习不能放弃", 409);
  }
  const db = await getDb();
  await db`
    UPDATE practice_sessions
    SET status = 'abandoned', last_activity_at = now(), updated_at = now()
    WHERE id = ${session.id} AND student_id = ${input.userId}
  `;
}

type OwnedAnswerRow = AnswerRow & {
  session_status: PracticeSessionStatus;
  session_target_score: number | null;
};

async function requireOwnedAnswer(
  userId: number,
  sessionId: string,
  answerId: string,
): Promise<OwnedAnswerRow> {
  if (!isUuid(sessionId) || !isUuid(answerId)) {
    throw new PracticeSessionError("作答记录不存在", 404);
  }
  const db = await getDb();
  const rows = await db<OwnedAnswerRow[]>`
    SELECT a.id, a.session_id, a.question_id, a.position, a.prompt_snapshot,
           COALESCE(t.title, '') AS topic_title,
           a.status, a.audio_path, a.audio_mime,
           a.audio_duration_ms,
           a.audio_size_bytes::float8 AS audio_size_bytes,
           a.transcript_raw, a.transcript_final, a.transcript_confirmed,
           a.scoring_status, a.scoring_error, a.score,
           a.overall_band::float8 AS overall_band,
           a.target_score::float8 AS target_score,
           a.updated_at,
           s.status AS session_status,
           s.target_score::float8 AS session_target_score
    FROM practice_answers a
    JOIN practice_sessions s ON s.id = a.session_id
    LEFT JOIN questions q ON q.id = a.question_id
    LEFT JOIN topics t ON t.id = q.topic_id
    WHERE a.id = ${answerId}
      AND a.session_id = ${sessionId}
      AND s.student_id = ${userId}
    LIMIT 1
  `;
  const row = rows[0];
  if (!row) throw new PracticeSessionError("作答记录不存在或无权访问", 404);
  if (row.session_status !== "in_progress") {
    throw new PracticeSessionError("当前练习已结束，不能再修改作答", 409);
  }
  return row;
}

/** 校验录音上传前权限，返回现有录音路径（用于替换后清理旧文件） */
export async function getAnswerForAudioUpload(input: {
  userId: number;
  sessionId: string;
  answerId: string;
}): Promise<{ audioPath: string | null }> {
  const row = await requireOwnedAnswer(
    input.userId,
    input.sessionId,
    input.answerId,
  );
  return { audioPath: row.audio_path };
}

export async function confirmAnswerAudio(input: {
  userId: number;
  sessionId: string;
  answerId: string;
  path: string;
  mime: string;
  durationMs: number;
  sizeBytes: number;
}): Promise<PracticeAnswerDetail> {
  await requireOwnedAnswer(input.userId, input.sessionId, input.answerId);
  const db = await getDb();
  const previous = await db.begin(async (tx) => {
    const rows = await tx<{ audio_path: string | null }[]>`
      SELECT audio_path FROM practice_answers
      WHERE id = ${input.answerId} AND session_id = ${input.sessionId}
      FOR UPDATE
    `;
    const oldPath = rows[0]?.audio_path ?? null;
    await tx`
      UPDATE practice_answers
      SET audio_path = ${input.path},
          audio_mime = ${input.mime},
          audio_duration_ms = ${input.durationMs},
          audio_size_bytes = ${input.sizeBytes},
          transcript_raw = NULL,
          transcript_final = NULL,
          transcript_confirmed = false,
          scoring_status = 'pending',
          scoring_error = NULL,
          score = NULL,
          overall_band = NULL,
          status = 'recorded',
          updated_at = now()
      WHERE id = ${input.answerId} AND session_id = ${input.sessionId}
    `;
    await tx`
      UPDATE practice_sessions
      SET last_activity_at = now(), updated_at = now()
      WHERE id = ${input.sessionId}
    `;
    return oldPath;
  });

  if (previous && previous !== input.path) {
    await removeRecordingObject(previous).catch(() => {});
  }

  const detail = await getAnswerDetail(input.sessionId, input.answerId);
  return detail;
}

async function getAnswerDetail(
  sessionId: string,
  answerId: string,
): Promise<PracticeAnswerDetail> {
  const db = await getDb();
  const rows = await db<AnswerRow[]>`
    SELECT a.id, a.session_id, a.question_id, a.position, a.prompt_snapshot,
           COALESCE(t.title, '') AS topic_title,
           a.status, a.audio_path, a.audio_mime,
           a.audio_duration_ms,
           a.audio_size_bytes::float8 AS audio_size_bytes,
           a.transcript_raw, a.transcript_final, a.transcript_confirmed,
           a.scoring_status, a.scoring_error, a.score,
           a.overall_band::float8 AS overall_band,
           a.target_score::float8 AS target_score,
           a.updated_at
    FROM practice_answers a
    LEFT JOIN questions q ON q.id = a.question_id
    LEFT JOIN topics t ON t.id = q.topic_id
    WHERE a.session_id = ${sessionId} AND a.id = ${answerId}
    LIMIT 1
  `;
  if (!rows[0]) throw new PracticeSessionError("作答记录不存在", 404);
  return withAudioUrl(rows[0]);
}

/** 获取用于转写的录音信息 */
export async function getAnswerForTranscription(input: {
  userId: number;
  sessionId: string;
  answerId: string;
}): Promise<{ audioPath: string; audioMime: string | null }> {
  const row = await requireOwnedAnswer(
    input.userId,
    input.sessionId,
    input.answerId,
  );
  if (!row.audio_path) {
    throw new PracticeSessionError("请先完成录音并上传后再转写");
  }
  return { audioPath: row.audio_path, audioMime: row.audio_mime };
}

/** 转写成功：写入口语稿并重置评分（未确认状态，等待学生检查/确认） */
export async function saveAnswerTranscription(input: {
  userId: number;
  sessionId: string;
  answerId: string;
  text: string;
}): Promise<PracticeAnswerDetail> {
  await requireOwnedAnswer(input.userId, input.sessionId, input.answerId);
  const db = await getDb();
  await db`
    UPDATE practice_answers
    SET transcript_raw = ${input.text},
        transcript_final = ${input.text},
        transcript_confirmed = false,
        scoring_status = 'pending',
        scoring_error = NULL,
        score = NULL,
        overall_band = NULL,
        status = 'transcribed',
        updated_at = now()
    WHERE id = ${input.answerId} AND session_id = ${input.sessionId}
  `;
  await db`
    UPDATE practice_sessions
    SET last_activity_at = now(), updated_at = now()
    WHERE id = ${input.sessionId}
  `;
  return getAnswerDetail(input.sessionId, input.answerId);
}

/** 保存/确认口语稿；文本变化时清空旧评分，需重新评分 */
export async function updateAnswerTranscript(input: {
  userId: number;
  sessionId: string;
  answerId: string;
  text: string;
  confirm: boolean;
}): Promise<PracticeAnswerDetail> {
  const row = await requireOwnedAnswer(
    input.userId,
    input.sessionId,
    input.answerId,
  );
  if (!row.audio_path) {
    throw new PracticeSessionError("请先完成录音并上传后再编辑口语稿");
  }
  const text = input.text.trim();
  if (text.length > 5000) {
    throw new PracticeSessionError("口语稿内容过长（最多 5000 字）");
  }
  if (input.confirm && !text) {
    throw new PracticeSessionError("口语稿不能为空，请填写或重新转写后再确认");
  }

  const changed = (row.transcript_final ?? "").trim() !== text;
  const resetScore = changed;
  const scoringStatus: PracticeScoringStatus = resetScore
    ? "pending"
    : row.scoring_status;
  let status: PracticeAnswerStatus;
  if (input.confirm) {
    status = scoringStatus === "done" ? "scored" : "transcribed";
  } else if (resetScore) {
    status = "transcribed";
  } else if (row.status === "pending") {
    status = "recorded";
  } else {
    status = row.status;
  }

  const db = await getDb();
  await db`
    UPDATE practice_answers
    SET transcript_final = ${text},
        transcript_confirmed = ${input.confirm},
        scoring_status = CASE WHEN ${resetScore} THEN 'pending' ELSE scoring_status END,
        scoring_error = CASE WHEN ${resetScore} THEN NULL ELSE scoring_error END,
        score = CASE WHEN ${resetScore} THEN NULL ELSE score END,
        overall_band = CASE WHEN ${resetScore} THEN NULL ELSE overall_band END,
        status = ${status},
        updated_at = now()
    WHERE id = ${input.answerId} AND session_id = ${input.sessionId}
  `;
  await db`
    UPDATE practice_sessions
    SET last_activity_at = now(), updated_at = now()
    WHERE id = ${input.sessionId}
  `;
  return getAnswerDetail(input.sessionId, input.answerId);
}

export async function skipAnswer(input: {
  userId: number;
  sessionId: string;
  answerId: string;
}): Promise<PracticeAnswerDetail> {
  const row = await requireOwnedAnswer(
    input.userId,
    input.sessionId,
    input.answerId,
  );
  if (row.status !== "scored") {
    const db = await getDb();
    await db`
      UPDATE practice_answers
      SET status = 'skipped', updated_at = now()
      WHERE id = ${input.answerId} AND session_id = ${input.sessionId}
    `;
    await db`
      UPDATE practice_sessions
      SET last_activity_at = now(), updated_at = now()
      WHERE id = ${input.sessionId}
    `;
  }
  return getAnswerDetail(input.sessionId, input.answerId);
}

/** 评分前检查并标记 processing，返回评分所需上下文 */
export async function beginAnswerScoring(input: {
  userId: number;
  sessionId: string;
  answerId: string;
}): Promise<{
  promptSnapshot: string;
  transcript: string;
  targetScore: number;
}> {
  const row = await requireOwnedAnswer(
    input.userId,
    input.sessionId,
    input.answerId,
  );
  if (!row.audio_path) {
    throw new PracticeSessionError("请先完成录音并上传");
  }
  const transcript = (row.transcript_final ?? "").trim();
  if (!transcript) {
    throw new PracticeSessionError("请先转写或填写口语稿并确认");
  }
  if (!row.transcript_confirmed) {
    throw new PracticeSessionError("请先确认口语稿后再进行 AI 评分");
  }
  const targetScore =
    typeof row.target_score === "number" && isValidTargetScore(row.target_score)
      ? row.target_score
      : typeof row.session_target_score === "number" &&
          isValidTargetScore(row.session_target_score)
        ? row.session_target_score
        : 6.5;

  const db = await getDb();
  await db`
    UPDATE practice_answers
    SET scoring_status = 'processing', scoring_error = NULL, updated_at = now()
    WHERE id = ${input.answerId} AND session_id = ${input.sessionId}
  `;
  return {
    promptSnapshot: row.prompt_snapshot,
    transcript,
    targetScore,
  };
}

export async function completeAnswerScoring(input: {
  userId: number;
  sessionId: string;
  answerId: string;
  score: SpeakingScore;
  overallBand: number;
}): Promise<PracticeAnswerDetail> {
  const db = await getDb();
  await db`
    UPDATE practice_answers
    SET score = ${db.json(input.score as never)},
        overall_band = ${input.overallBand},
        scoring_status = 'done',
        scoring_error = NULL,
        status = 'scored',
        updated_at = now()
    WHERE id = ${input.answerId} AND session_id = ${input.sessionId}
  `;
  await db`
    UPDATE practice_sessions
    SET last_activity_at = now(), updated_at = now()
    WHERE id = ${input.sessionId} AND student_id = ${input.userId}
  `;
  return getAnswerDetail(input.sessionId, input.answerId);
}

export async function failAnswerScoring(input: {
  sessionId: string;
  answerId: string;
  message: string;
}): Promise<void> {
  const db = await getDb();
  await db`
    UPDATE practice_answers
    SET scoring_status = 'failed',
        scoring_error = ${input.message.slice(0, 500)},
        updated_at = now()
    WHERE id = ${input.answerId} AND session_id = ${input.sessionId}
  `;
}
