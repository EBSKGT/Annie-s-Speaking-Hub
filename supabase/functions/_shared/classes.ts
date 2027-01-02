import { getDb } from "./db.ts";
import type { AuthUser } from "./auth.ts";
import { isUuid } from "./materials.ts";
import { getPracticeSessionDetailForStudent } from "./practice/sessions.ts";
import type { PracticeSessionDetail } from "./practice/types.ts";
import {
  removeClassBadgeByUrl,
  uploadClassBadgeObject,
} from "./supabase/storage.ts";

export class ClassError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "ClassError";
    this.status = status;
  }
}

export const ASSIGNMENT_DIRECTIONS = ["practice", "exam", "learn"] as const;
export type AssignmentDirection = (typeof ASSIGNMENT_DIRECTIONS)[number];

function toIso(value: Date | string | null): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  return new Date(value).toISOString();
}

function normalizeDirection(value: unknown): AssignmentDirection {
  return value === "exam" || value === "learn" ? value : "practice";
}

export type ClassSummary = {
  id: string;
  name: string;
  join_code: string;
  avatar_url: string | null;
  description: string | null;
  teacher_id: number | null;
  teacher_name: string | null;
  member_count: number;
  assignment_count: number;
  created_at: string;
};

export type ClassMemberItem = {
  student_id: number;
  display_name: string;
  real_name: string | null;
  email: string | null;
  joined_at: string;
};

export type AssignmentSummary = {
  id: string;
  class_id: string;
  class_name: string;
  title: string;
  description: string | null;
  direction: AssignmentDirection;
  part: number;
  total_questions: number;
  due_at: string | null;
  status: string;
  created_at: string;
  submitted_count: number;
  graded_count: number;
  total_students: number;
};

export type AssignmentRosterItem = {
  student_id: number;
  display_name: string;
  real_name: string | null;
  email: string | null;
  joined_at: string;
  submitted: boolean;
  submission_id: string | null;
  submitted_at: string | null;
  review_status: string | null;
  reviewed_at: string | null;
  session_id: string | null;
  teacher_feedback: string | null;
  average_band: number | null;
};

export type HomeworkListItem = {
  id: string;
  class_id: string;
  class_name: string;
  title: string;
  description: string | null;
  direction: AssignmentDirection;
  part: number;
  total_questions: number;
  due_at: string | null;
  status: "pending" | "submitted" | "graded";
  created_at: string;
  submission_id: string | null;
  submitted_at: string | null;
  review_status: string | null;
  teacher_feedback: string | null;
  average_band: number | null;
  draft_session_id: string | null;
};

export type AssignmentQuestionItem = {
  id: string;
  text: string;
  topic_title: string;
};

export type StudentHomeworkDetail = {
  id: string;
  class_id: string;
  class_name: string;
  title: string;
  description: string | null;
  direction: AssignmentDirection;
  part: number;
  total_questions: number;
  due_at: string | null;
  status: "pending" | "submitted" | "graded";
  created_at: string;
  questions: AssignmentQuestionItem[];
  submission: {
    id: string;
    submitted_at: string | null;
    review_status: string | null;
    teacher_feedback: string | null;
    session_id: string | null;
  } | null;
  draft_session_id: string | null;
};

const BADGE_MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function validateClassName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) throw new ClassError("请填写班级名称");
  if (name.length > 50) throw new ClassError("班级名称不能超过 50 个字");
  return name;
}

function validateDescription(value: unknown, max = 500): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new ClassError("说明内容不正确");
  const text = value.trim();
  if (text.length > max) throw new ClassError(`说明不能超过 ${max} 个字`);
  return text || null;
}

function generateJoinCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i += 1) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return code;
}

async function uniqueJoinCode(): Promise<string> {
  const db = await getDb();
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const code = generateJoinCode();
    const rows = await db<{ id: string }[]>`
      SELECT id FROM classes WHERE upper(join_code) = ${code} LIMIT 1
    `;
    if (!rows[0]) return code;
  }
  return generateJoinCode() + String(Date.now() % 100);
}

async function requireClassForTeacher(
  classId: string,
  user: AuthUser,
): Promise<{
  id: string;
  teacher_id: number | null;
  avatar_url: string | null;
  name: string;
  join_code: string | null;
}> {
  if (!isUuid(classId)) throw new ClassError("班级不存在", 404);
  const db = await getDb();
  const rows = await db<
    {
      id: string;
      teacher_id: number | null;
      avatar_url: string | null;
      name: string;
      join_code: string | null;
    }[]
  >`
    SELECT id, teacher_id, avatar_url, name, join_code
    FROM classes
    WHERE id = ${classId}
    LIMIT 1
  `;
  const row = rows[0];
  if (!row) throw new ClassError("班级不存在", 404);
  if (user.role !== "admin" && row.teacher_id !== user.id) {
    throw new ClassError("无权访问该班级", 403);
  }
  return row;
}

async function listAssignmentSummaries(
  classId: string,
): Promise<AssignmentSummary[]> {
  const db = await getDb();
  const rows = await db<
    {
      id: string;
      class_id: string;
      class_name: string;
      title: string;
      description: string | null;
      direction: string;
      part: number;
      total_questions: number;
      due_at: Date | string | null;
      status: string;
      created_at: Date | string;
      submitted_count: number;
      graded_count: number;
      total_students: number;
    }[]
  >`
    SELECT a.id, a.class_id, c.name AS class_name, a.title, a.description,
           a.direction, a.part, a.total_questions, a.due_at, a.status,
           a.created_at,
           (SELECT COUNT(*)::int FROM assignment_submissions s WHERE s.assignment_id = a.id) AS submitted_count,
           (SELECT COUNT(*)::int FROM assignment_submissions s WHERE s.assignment_id = a.id AND s.review_status = 'graded') AS graded_count,
           (SELECT COUNT(*)::int FROM class_members cm WHERE cm.class_id = a.class_id) AS total_students
    FROM assignments a
    JOIN classes c ON c.id = a.class_id
    WHERE a.class_id = ${classId}
    ORDER BY a.created_at DESC
  `;
  return rows.map((row) => ({
    id: row.id,
    class_id: row.class_id,
    class_name: row.class_name,
    title: row.title,
    description: row.description,
    direction: normalizeDirection(row.direction),
    part: row.part,
    total_questions: Number(row.total_questions ?? 0),
    due_at: toIso(row.due_at),
    status: row.status,
    created_at: toIso(row.created_at) ?? "",
    submitted_count: Number(row.submitted_count ?? 0),
    graded_count: Number(row.graded_count ?? 0),
    total_students: Number(row.total_students ?? 0),
  }));
}

// ============================================================
// 老师：班级管理
// ============================================================
export async function listTeacherClasses(
  user: AuthUser,
): Promise<ClassSummary[]> {
  const db = await getDb();
  const isAdmin = user.role === "admin";
  const rows = await db<
    {
      id: string;
      name: string;
      join_code: string | null;
      avatar_url: string | null;
      description: string | null;
      teacher_id: number | null;
      teacher_name: string | null;
      member_count: number;
      assignment_count: number;
      created_at: Date | string;
    }[]
  >`
    SELECT c.id, c.name, c.join_code, c.avatar_url, c.description,
           c.teacher_id, tp.display_name AS teacher_name,
           (SELECT COUNT(*)::int FROM class_members cm WHERE cm.class_id = c.id) AS member_count,
           (SELECT COUNT(*)::int FROM assignments a WHERE a.class_id = c.id) AS assignment_count,
           c.created_at
    FROM classes c
    LEFT JOIN profiles tp ON tp.id = c.teacher_id
    WHERE c.is_active = true
      AND (${isAdmin}::boolean OR c.teacher_id = ${user.id})
    ORDER BY c.created_at DESC
  `;
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    join_code: row.join_code ?? "",
    avatar_url: row.avatar_url,
    description: row.description,
    teacher_id: row.teacher_id,
    teacher_name: row.teacher_name,
    member_count: Number(row.member_count ?? 0),
    assignment_count: Number(row.assignment_count ?? 0),
    created_at: toIso(row.created_at) ?? "",
  }));
}

export async function createClass(input: {
  user: AuthUser;
  name: unknown;
  description?: unknown;
}): Promise<ClassSummary> {
  const name = validateClassName(input.name);
  const description = validateDescription(input.description);
  const joinCode = await uniqueJoinCode();
  const db = await getDb();
  const rows = await db<
    {
      id: string;
      name: string;
      join_code: string;
      avatar_url: string | null;
      description: string | null;
      teacher_id: number | null;
      created_at: Date | string;
    }[]
  >`
    INSERT INTO classes (name, description, teacher_id, join_code, is_active)
    VALUES (${name}, ${description}, ${input.user.id}, ${joinCode}, true)
    RETURNING id, name, join_code, avatar_url, description, teacher_id, created_at
  `;
  const row = rows[0];
  return {
    id: row.id,
    name: row.name,
    join_code: row.join_code,
    avatar_url: row.avatar_url,
    description: row.description,
    teacher_id: row.teacher_id,
    teacher_name: input.user.display_name,
    member_count: 0,
    assignment_count: 0,
    created_at: toIso(row.created_at) ?? "",
  };
}

export async function updateClass(input: {
  classId: string;
  user: AuthUser;
  name?: unknown;
  description?: unknown;
  regenerate_code?: unknown;
}): Promise<ClassSummary> {
  const existing = await requireClassForTeacher(input.classId, input.user);
  const db = await getDb();
  const name =
    input.name === undefined ? null : validateClassName(input.name);
  const description =
    input.description === undefined ? undefined : validateDescription(input.description);
  let nextCode: string | null = null;
  if (input.regenerate_code === true) {
    nextCode = await uniqueJoinCode();
  }
  if (name !== null) {
    await db`UPDATE classes SET name = ${name}, updated_at = now() WHERE id = ${existing.id}`;
  }
  if (description !== undefined) {
    await db`UPDATE classes SET description = ${description}, updated_at = now() WHERE id = ${existing.id}`;
  }
  if (nextCode) {
    await db`UPDATE classes SET join_code = ${nextCode}, updated_at = now() WHERE id = ${existing.id}`;
  }
  const rows = await db<
    {
      id: string;
      name: string;
      join_code: string | null;
      avatar_url: string | null;
      description: string | null;
      teacher_id: number | null;
      teacher_name: string | null;
      member_count: number;
      assignment_count: number;
      created_at: Date | string;
    }[]
  >`
    SELECT c.id, c.name, c.join_code, c.avatar_url, c.description,
           c.teacher_id, tp.display_name AS teacher_name,
           (SELECT COUNT(*)::int FROM class_members cm WHERE cm.class_id = c.id) AS member_count,
           (SELECT COUNT(*)::int FROM assignments a WHERE a.class_id = c.id) AS assignment_count,
           c.created_at
    FROM classes c
    LEFT JOIN profiles tp ON tp.id = c.teacher_id
    WHERE c.id = ${existing.id}
    LIMIT 1
  `;
  const row = rows[0];
  return {
    id: row.id,
    name: row.name,
    join_code: row.join_code ?? "",
    avatar_url: row.avatar_url,
    description: row.description,
    teacher_id: row.teacher_id,
    teacher_name: row.teacher_name,
    member_count: Number(row.member_count ?? 0),
    assignment_count: Number(row.assignment_count ?? 0),
    created_at: toIso(row.created_at) ?? "",
  };
}

export async function uploadClassBadge(input: {
  classId: string;
  user: AuthUser;
  bytes: Uint8Array;
  contentType: string;
}): Promise<{ avatar_url: string }> {
  const existing = await requireClassForTeacher(input.classId, input.user);
  const ext = BADGE_MIME_EXT[input.contentType];
  if (!ext) throw new ClassError("班徽仅支持 JPG、PNG、WebP 图片");
  const path = `${existing.id}/${crypto.randomUUID()}.${ext}`;
  const avatarUrl = await uploadClassBadgeObject({
    path,
    data: input.bytes,
    contentType: input.contentType,
  });
  const db = await getDb();
  await db`
    UPDATE classes SET avatar_url = ${avatarUrl}, updated_at = now()
    WHERE id = ${existing.id}
  `;
  if (existing.avatar_url) {
    await removeClassBadgeByUrl(existing.avatar_url).catch(() => {});
  }
  return { avatar_url: avatarUrl };
}

export async function getTeacherClassDetail(input: {
  classId: string;
  user: AuthUser;
}): Promise<{
  class_info: {
    id: string;
    name: string;
    join_code: string;
    avatar_url: string | null;
    description: string | null;
    teacher_id: number | null;
    created_at: string;
  };
  members: ClassMemberItem[];
  assignments: AssignmentSummary[];
}> {
  if (!isUuid(input.classId)) throw new ClassError("班级不存在", 404);
  const db = await getDb();
  // 单次查询完成权限校验与班级信息读取，避免重复查一次 classes
  const fullRows = await db<
    {
      id: string;
      name: string;
      join_code: string | null;
      avatar_url: string | null;
      description: string | null;
      teacher_id: number | null;
      created_at: Date | string;
    }[]
  >`
    SELECT id, name, join_code, avatar_url, description, teacher_id, created_at
    FROM classes WHERE id = ${input.classId} LIMIT 1
  `;
  const info = fullRows[0];
  if (!info) throw new ClassError("班级不存在", 404);
  if (input.user.role !== "admin" && info.teacher_id !== input.user.id) {
    throw new ClassError("无权访问该班级", 403);
  }
  // 成员列表与作业统计并行查询，减少串行 RTT
  const [memberRows, assignments] = await Promise.all([
    db<
      {
        student_id: number;
        display_name: string;
        real_name: string | null;
        email: string | null;
        joined_at: Date | string;
      }[]
    >`
      SELECT cm.student_id, p.display_name, p.real_name, p.email, cm.joined_at
      FROM class_members cm
      JOIN profiles p ON p.id = cm.student_id
      WHERE cm.class_id = ${info.id}
      ORDER BY cm.joined_at ASC
    `,
    listAssignmentSummaries(info.id),
  ]);
  return {
    class_info: {
      id: info.id,
      name: info.name,
      join_code: info.join_code ?? "",
      avatar_url: info.avatar_url,
      description: info.description,
      teacher_id: info.teacher_id,
      created_at: toIso(info.created_at) ?? "",
    },
    members: memberRows.map((row) => ({
      student_id: row.student_id,
      display_name: row.display_name,
      real_name: row.real_name,
      email: row.email,
      joined_at: toIso(row.joined_at) ?? "",
    })),
    assignments,
  };
}

// ============================================================
// 学生：加入班级 / 我的班级
// ============================================================
export async function joinClassByCode(input: {
  userId: number;
  code: unknown;
}): Promise<{ class: ClassSummary; already_joined: boolean }> {
  const code =
    typeof input.code === "string"
      ? input.code.trim().toUpperCase().replace(/\s+/g, "")
      : "";
  if (!code) throw new ClassError("请输入班级码");
  if (!/^[A-Z0-9]{4,16}$/.test(code)) {
    throw new ClassError("班级码格式不正确");
  }
  const db = await getDb();
  const rows = await db<
    {
      id: string;
      name: string;
      join_code: string | null;
      avatar_url: string | null;
      description: string | null;
      teacher_id: number | null;
      teacher_name: string | null;
      created_at: Date | string;
    }[]
  >`
    SELECT c.id, c.name, c.join_code, c.avatar_url, c.description,
           c.teacher_id, tp.display_name AS teacher_name, c.created_at
    FROM classes c
    LEFT JOIN profiles tp ON tp.id = c.teacher_id
    WHERE upper(c.join_code) = ${code} AND c.is_active = true
    LIMIT 1
  `;
  const classRow = rows[0];
  if (!classRow) throw new ClassError("班级码无效或班级已停用", 404);
  const joined = await db<{ id: string }[]>`
    INSERT INTO class_members (class_id, student_id)
    VALUES (${classRow.id}, ${input.userId})
    ON CONFLICT (class_id, student_id) DO NOTHING
    RETURNING id
  `;
  await db`
    UPDATE profiles SET class_id = ${classRow.id}, updated_at = now()
    WHERE id = ${input.userId}
  `;
  return {
    class: {
      id: classRow.id,
      name: classRow.name,
      join_code: classRow.join_code ?? "",
      avatar_url: classRow.avatar_url,
      description: classRow.description,
      teacher_id: classRow.teacher_id,
      teacher_name: classRow.teacher_name,
      member_count: 0,
      assignment_count: 0,
      created_at: toIso(classRow.created_at) ?? "",
    },
    already_joined: joined.length === 0,
  };
}

export async function listStudentClasses(input: {
  userId: number;
}): Promise<
  {
    id: string;
    name: string;
    join_code: string;
    avatar_url: string | null;
    description: string | null;
    teacher_name: string | null;
    assignment_count: number;
    joined_at: string;
  }[]
> {
  const db = await getDb();
  const rows = await db<
    {
      id: string;
      name: string;
      join_code: string | null;
      avatar_url: string | null;
      description: string | null;
      teacher_name: string | null;
      assignment_count: number;
      joined_at: Date | string;
    }[]
  >`
    SELECT c.id, c.name, c.join_code, c.avatar_url, c.description,
           tp.display_name AS teacher_name,
           (SELECT COUNT(*)::int FROM assignments a WHERE a.class_id = c.id AND a.status = 'published') AS assignment_count,
           cm.joined_at
    FROM class_members cm
    JOIN classes c ON c.id = cm.class_id
    LEFT JOIN profiles tp ON tp.id = c.teacher_id
    WHERE cm.student_id = ${input.userId} AND c.is_active = true
    ORDER BY cm.joined_at DESC
  `;
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    join_code: row.join_code ?? "",
    avatar_url: row.avatar_url,
    description: row.description,
    teacher_name: row.teacher_name,
    assignment_count: Number(row.assignment_count ?? 0),
    joined_at: toIso(row.joined_at) ?? "",
  }));
}

// ============================================================
// 老师：布置作业
// ============================================================
export async function listAvailableAssignmentTopics(): Promise<
  {
    id: string;
    title: string;
    year: number;
    quarter: number;
    questions: { id: string; text: string }[];
  }[]
> {
  const db = await getDb();
  const rows = await db<
    {
      topic_id: string;
      topic_title: string;
      year: number;
      quarter: number;
      question_id: string | null;
      question_text: string | null;
    }[]
  >`
    SELECT t.id AS topic_id, t.title AS topic_title, t.year, t.quarter,
           q.id AS question_id, btrim(q.question_text) AS question_text
    FROM topics t
    LEFT JOIN questions q
      ON q.topic_id = t.id
     AND q.question_text IS NOT NULL
     AND btrim(q.question_text) <> ''
    WHERE t.part = 1
    ORDER BY t.year DESC, t.quarter DESC, t.created_at DESC, q.created_at ASC
  `;
  const map = new Map<
    string,
    {
      id: string;
      title: string;
      year: number;
      quarter: number;
      questions: { id: string; text: string }[];
    }
  >();
  for (const row of rows) {
    let topic = map.get(row.topic_id);
    if (!topic) {
      topic = {
        id: row.topic_id,
        title: row.topic_title,
        year: row.year,
        quarter: row.quarter,
        questions: [],
      };
      map.set(row.topic_id, topic);
    }
    if (row.question_id && row.question_text) {
      topic.questions.push({ id: row.question_id, text: row.question_text });
    }
  }
  return Array.from(map.values()).filter((topic) => topic.questions.length > 0);
}

function shuffleIds<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export async function createAssignment(input: {
  classId: string;
  user: AuthUser;
  body: Record<string, unknown>;
}): Promise<{ assignment_id: string; total_questions: number }> {
  const classRow = await requireClassForTeacher(input.classId, input.user);
  const body = input.body;
  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title) throw new ClassError("请填写作业标题");
  if (title.length > 100) throw new ClassError("作业标题不能超过 100 个字");
  const description = validateDescription(body.description, 1000);
  const directionInput = body.direction;
  if (
    directionInput !== "practice" &&
    directionInput !== "exam" &&
    directionInput !== "learn"
  ) {
    throw new ClassError("作业方向不正确");
  }
  const direction = directionInput as AssignmentDirection;

  let dueAt: string | null = null;
  if (typeof body.due_at === "string" && body.due_at.trim()) {
    const parsed = new Date(body.due_at);
    if (Number.isNaN(parsed.getTime())) {
      throw new ClassError("截止时间格式不正确");
    }
    dueAt = parsed.toISOString();
  }

  const db = await getDb();
  let chosenQuestionIds: string[] = [];
  const topicIdsRaw = Array.isArray(body.topic_ids) ? body.topic_ids : [];
  const topicIds = topicIdsRaw.filter(
    (item): item is string => typeof item === "string" && isUuid(item),
  );
  const explicitQuestionIds = Array.isArray(body.question_ids)
    ? body.question_ids.filter(
        (item): item is string => typeof item === "string" && isUuid(item),
      )
    : [];

  if (explicitQuestionIds.length > 0) {
    const unique = Array.from(new Set(explicitQuestionIds));
    const rows = await db<{ id: string }[]>`
      SELECT q.id
      FROM questions q
      JOIN topics t ON t.id = q.topic_id
      WHERE q.id = ANY(${unique}::uuid[])
        AND t.part = 1
        AND q.question_text IS NOT NULL
        AND btrim(q.question_text) <> ''
    `;
    if (rows.length !== unique.length) {
      throw new ClassError("存在无效的题目，请刷新后重新选择");
    }
    chosenQuestionIds = unique;
  } else {
    if (topicIds.length === 0) {
      throw new ClassError("请选择作业主题或指定题目");
    }
    const countRaw = Number(body.total_questions);
    if (!Number.isInteger(countRaw) || countRaw <= 0 || countRaw > 100) {
      throw new ClassError("请填写正确的固定题目数量（1–100）");
    }
    const rows = await db<{ id: string }[]>`
      SELECT q.id
      FROM questions q
      JOIN topics t ON t.id = q.topic_id
      WHERE t.id = ANY(${topicIds}::uuid[])
        AND t.part = 1
        AND q.question_text IS NOT NULL
        AND btrim(q.question_text) <> ''
    `;
    const allIds: string[] = (rows as { id: string }[]).map((row) => row.id);
    if (allIds.length === 0) {
      throw new ClassError("所选主题暂时没有可用题目");
    }
    if (countRaw > allIds.length) {
      throw new ClassError(
        `所选主题共有 ${allIds.length} 道题，不能布置 ${countRaw} 道`,
      );
    }
    chosenQuestionIds = shuffleIds(allIds).slice(0, countRaw);
  }

  const storedTopicIds =
    topicIds.length > 0
      ? topicIds
      : Array.from(
          new Set(
            (
              await db<{ topic_id: string | null }[]>`
                SELECT topic_id FROM questions
                WHERE id = ANY(${chosenQuestionIds}::uuid[])
              `
            )
              .map((row) => row.topic_id)
              .filter((id): id is string => Boolean(id)),
          ),
        );

  const assignmentId = await db.begin(async (tx) => {
    const rows = await tx<{ id: string }[]>`
      INSERT INTO assignments (
        class_id, created_by, title, description, part, direction, due_at,
        status, total_questions, topic_ids, question_ids
      )
      VALUES (
        ${classRow.id}, ${input.user.id}, ${title}, ${description}, 1,
        ${direction}, ${dueAt}, 'published', ${chosenQuestionIds.length},
        ${storedTopicIds}::uuid[], ${chosenQuestionIds}::uuid[]
      )
      RETURNING id
    `;
    const id = rows[0].id;
    for (let index = 0; index < chosenQuestionIds.length; index += 1) {
      await tx`
        INSERT INTO assignment_questions (assignment_id, question_id, order_index)
        VALUES (${id}, ${chosenQuestionIds[index]}, ${index})
        ON CONFLICT (assignment_id, question_id) DO NOTHING
      `;
    }
    return id;
  });

  return { assignment_id: assignmentId, total_questions: chosenQuestionIds.length };
}

// ============================================================
// 学生：作业列表 / 详情
// ============================================================
export async function listStudentHomework(input: {
  userId: number;
  classId?: string | null;
}): Promise<HomeworkListItem[]> {
  const classId =
    input.classId && isUuid(input.classId) ? input.classId : null;
  const db = await getDb();
  const rows = await db<
    {
      id: string;
      class_id: string;
      class_name: string;
      title: string;
      description: string | null;
      direction: string;
      part: number;
      total_questions: number;
      due_at: Date | string | null;
      created_at: Date | string;
      submission_id: string | null;
      submitted_at: Date | string | null;
      review_status: string | null;
      teacher_feedback: string | null;
      average_band: number | null;
      draft_session_id: string | null;
    }[]
  >`
    SELECT a.id, a.class_id, c.name AS class_name, a.title, a.description,
           a.direction, a.part, a.total_questions, a.due_at, a.created_at,
           s.id AS submission_id, s.submitted_at, s.review_status,
           s.teacher_feedback,
           (
             SELECT round(AVG(pa.overall_band)::numeric, 1)::float8
             FROM practice_answers pa
             WHERE pa.session_id = s.session_id AND pa.overall_band IS NOT NULL
           ) AS average_band,
           (
             SELECT ps.id FROM practice_sessions ps
             WHERE ps.student_id = ${input.userId}
               AND ps.assignment_id = a.id
               AND ps.status = 'in_progress'
             ORDER BY ps.last_activity_at DESC
             LIMIT 1
           ) AS draft_session_id
    FROM assignments a
    JOIN classes c ON c.id = a.class_id
    JOIN class_members cm
      ON cm.class_id = a.class_id
     AND cm.student_id = ${input.userId}
    LEFT JOIN assignment_submissions s
      ON s.assignment_id = a.id
     AND s.student_id = ${input.userId}
    WHERE a.status = 'published'
      AND (${classId}::uuid IS NULL OR a.class_id = ${classId}::uuid)
    ORDER BY a.created_at DESC
  `;
  return rows.map((row) => {
    const status: HomeworkListItem["status"] = row.submission_id
      ? row.review_status === "graded"
        ? "graded"
        : "submitted"
      : "pending";
    return {
      id: row.id,
      class_id: row.class_id,
      class_name: row.class_name,
      title: row.title,
      description: row.description,
      direction: normalizeDirection(row.direction),
      part: row.part,
      total_questions: Number(row.total_questions ?? 0),
      due_at: toIso(row.due_at),
      status,
      created_at: toIso(row.created_at) ?? "",
      submission_id: row.submission_id,
      submitted_at: toIso(row.submitted_at),
      review_status: row.review_status,
      teacher_feedback: row.teacher_feedback,
      average_band:
        row.average_band === null || row.average_band === undefined
          ? null
          : Number(row.average_band),
      draft_session_id: row.draft_session_id,
    };
  });
}

async function loadOrderedQuestions(
  questionIds: string[],
): Promise<AssignmentQuestionItem[]> {
  if (questionIds.length === 0) return [];
  const db = await getDb();
  const rows = await db<
    {
      id: string;
      question_text: string | null;
      topic_title: string | null;
    }[]
  >`
    SELECT q.id, btrim(q.question_text) AS question_text,
           COALESCE(t.title, '') AS topic_title
    FROM questions q
    LEFT JOIN topics t ON t.id = q.topic_id
    WHERE q.id = ANY(${questionIds}::uuid[])
  `;
  const list = rows as {
    id: string;
    question_text: string | null;
    topic_title: string | null;
  }[];
  const map = new Map(list.map((row) => [row.id, row] as const));
  const result: AssignmentQuestionItem[] = [];
  for (const id of questionIds) {
    const row = map.get(id);
    if (!row?.question_text) continue;
    result.push({
      id: row.id,
      text: row.question_text,
      topic_title: row.topic_title ?? "",
    });
  }
  return result;
}

export async function getStudentHomeworkDetail(input: {
  userId: number;
  assignmentId: string;
}): Promise<StudentHomeworkDetail> {
  if (!isUuid(input.assignmentId)) throw new ClassError("作业不存在", 404);
  const db = await getDb();
  const rows = await db<
    {
      id: string;
      class_id: string;
      class_name: string;
      title: string;
      description: string | null;
      direction: string;
      part: number;
      total_questions: number;
      due_at: Date | string | null;
      created_at: Date | string;
      question_ids: string[];
      submission_id: string | null;
      submitted_at: Date | string | null;
      review_status: string | null;
      teacher_feedback: string | null;
      session_id: string | null;
    }[]
  >`
    SELECT a.id, a.class_id, c.name AS class_name, a.title, a.description,
           a.direction, a.part, a.total_questions, a.due_at, a.created_at,
           a.question_ids,
           s.id AS submission_id, s.submitted_at, s.review_status,
           s.teacher_feedback, s.session_id
    FROM assignments a
    JOIN classes c ON c.id = a.class_id
    JOIN class_members cm
      ON cm.class_id = a.class_id
     AND cm.student_id = ${input.userId}
    LEFT JOIN assignment_submissions s
      ON s.assignment_id = a.id
     AND s.student_id = ${input.userId}
    WHERE a.id = ${input.assignmentId}
      AND a.status = 'published'
    LIMIT 1
  `;
  const row = rows[0];
  if (!row) throw new ClassError("作业不存在或你未加入对应班级", 404);

  const draftRows = await db<{ id: string }[]>`
    SELECT id FROM practice_sessions
    WHERE student_id = ${input.userId}
      AND assignment_id = ${input.assignmentId}
      AND status = 'in_progress'
    ORDER BY last_activity_at DESC
    LIMIT 1
  `;

  const questions = await loadOrderedQuestions(row.question_ids ?? []);
  const status: StudentHomeworkDetail["status"] = row.submission_id
    ? row.review_status === "graded"
      ? "graded"
      : "submitted"
    : "pending";

  return {
    id: row.id,
    class_id: row.class_id,
    class_name: row.class_name,
    title: row.title,
    description: row.description,
    direction: normalizeDirection(row.direction),
    part: row.part,
    total_questions: Number(row.total_questions ?? 0),
    due_at: toIso(row.due_at),
    status,
    created_at: toIso(row.created_at) ?? "",
    questions,
    submission: row.submission_id
      ? {
          id: row.submission_id,
          submitted_at: toIso(row.submitted_at),
          review_status: row.review_status,
          teacher_feedback: row.teacher_feedback,
          session_id: row.session_id,
        }
      : null,
    draft_session_id: draftRows[0]?.id ?? null,
  };
}

// ============================================================
// 老师：收作业 / 查看学生详情 / 批改
// ============================================================
export async function getTeacherAssignmentDetail(input: {
  assignmentId: string;
  user: AuthUser;
}): Promise<{
  assignment: {
    id: string;
    class_id: string;
    class_name: string;
    title: string;
    description: string | null;
    direction: AssignmentDirection;
    part: number;
    total_questions: number;
    due_at: string | null;
    status: string;
    created_at: string;
  };
  questions: AssignmentQuestionItem[];
  roster: AssignmentRosterItem[];
  stats: {
    total_students: number;
    submitted_count: number;
    unsubmitted_count: number;
    graded_count: number;
  };
}> {
  if (!isUuid(input.assignmentId)) throw new ClassError("作业不存在", 404);
  const db = await getDb();
  const rows = await db<
    {
      id: string;
      class_id: string;
      class_name: string;
      title: string;
      description: string | null;
      direction: string;
      part: number;
      total_questions: number;
      due_at: Date | string | null;
      status: string;
      created_at: Date | string;
      question_ids: string[];
      teacher_id: number | null;
    }[]
  >`
    SELECT a.id, a.class_id, c.name AS class_name, a.title, a.description,
           a.direction, a.part, a.total_questions, a.due_at, a.status,
           a.created_at, a.question_ids, c.teacher_id
    FROM assignments a
    JOIN classes c ON c.id = a.class_id
    WHERE a.id = ${input.assignmentId}
    LIMIT 1
  `;
  const assignment = rows[0];
  if (!assignment) throw new ClassError("作业不存在", 404);
  if (
    input.user.role !== "admin" &&
    assignment.teacher_id !== input.user.id
  ) {
    throw new ClassError("无权查看该作业", 403);
  }

  const rosterRows = await db<
    {
      student_id: number;
      display_name: string;
      real_name: string | null;
      email: string | null;
      joined_at: Date | string;
      submission_id: string | null;
      submitted_at: Date | string | null;
      review_status: string | null;
      reviewed_at: Date | string | null;
      session_id: string | null;
      teacher_feedback: string | null;
      average_band: number | null;
    }[]
  >`
    SELECT cm.student_id, p.display_name, p.real_name, p.email, cm.joined_at,
           s.id AS submission_id, s.submitted_at, s.review_status,
           s.reviewed_at, s.session_id, s.teacher_feedback,
           (
             SELECT round(AVG(pa.overall_band)::numeric, 1)::float8
             FROM practice_answers pa
             WHERE pa.session_id = s.session_id AND pa.overall_band IS NOT NULL
           ) AS average_band
    FROM class_members cm
    JOIN profiles p ON p.id = cm.student_id
    LEFT JOIN assignment_submissions s
      ON s.assignment_id = ${assignment.id}
     AND s.student_id = cm.student_id
    WHERE cm.class_id = ${assignment.class_id}
    ORDER BY (s.id IS NOT NULL) DESC, (s.review_status = 'graded') DESC, p.display_name ASC
  `;
  const roster: AssignmentRosterItem[] = rosterRows.map((row) => ({
    student_id: row.student_id,
    display_name: row.display_name,
    real_name: row.real_name,
    email: row.email,
    joined_at: toIso(row.joined_at) ?? "",
    submitted: Boolean(row.submission_id),
    submission_id: row.submission_id,
    submitted_at: toIso(row.submitted_at),
    review_status: row.review_status,
    reviewed_at: toIso(row.reviewed_at),
    session_id: row.session_id,
    teacher_feedback: row.teacher_feedback,
    average_band:
      row.average_band === null || row.average_band === undefined
        ? null
        : Number(row.average_band),
  }));
  const submittedCount = roster.filter((item) => item.submitted).length;
  const gradedCount = roster.filter((item) => item.review_status === "graded").length;
  const questions = await loadOrderedQuestions(assignment.question_ids ?? []);
  return {
    assignment: {
      id: assignment.id,
      class_id: assignment.class_id,
      class_name: assignment.class_name,
      title: assignment.title,
      description: assignment.description,
      direction: normalizeDirection(assignment.direction),
      part: assignment.part,
      total_questions: Number(assignment.total_questions ?? 0),
      due_at: toIso(assignment.due_at),
      status: assignment.status,
      created_at: toIso(assignment.created_at) ?? "",
    },
    questions,
    roster,
    stats: {
      total_students: roster.length,
      submitted_count: submittedCount,
      unsubmitted_count: roster.length - submittedCount,
      graded_count: gradedCount,
    },
  };
}

export async function getSubmissionDetailForTeacher(input: {
  submissionId: string;
  user: AuthUser;
}): Promise<{
  submission: {
    id: string;
    assignment_id: string;
    assignment_title: string;
    class_id: string;
    class_name: string;
    submitted_at: string | null;
    review_status: string;
    teacher_feedback: string | null;
    reviewed_at: string | null;
  };
  student: {
    id: number;
    display_name: string;
    real_name: string | null;
    email: string | null;
  };
  session: PracticeSessionDetail | null;
}> {
  if (!isUuid(input.submissionId)) throw new ClassError("提交记录不存在", 404);
  const db = await getDb();
  const rows = await db<
    {
      id: string;
      assignment_id: string;
      student_id: number;
      session_id: string | null;
      review_status: string;
      teacher_feedback: string | null;
      reviewed_at: Date | string | null;
      submitted_at: Date | string | null;
      assignment_title: string;
      class_id: string;
      class_name: string;
      teacher_id: number | null;
      display_name: string;
      real_name: string | null;
      email: string | null;
    }[]
  >`
    SELECT s.id, s.assignment_id, s.student_id, s.session_id,
           s.review_status, s.teacher_feedback, s.reviewed_at, s.submitted_at,
           a.title AS assignment_title, a.class_id, c.name AS class_name,
           c.teacher_id, p.display_name, p.real_name, p.email
    FROM assignment_submissions s
    JOIN assignments a ON a.id = s.assignment_id
    JOIN classes c ON c.id = a.class_id
    JOIN profiles p ON p.id = s.student_id
    WHERE s.id = ${input.submissionId}
    LIMIT 1
  `;
  const row = rows[0];
  if (!row) throw new ClassError("提交记录不存在", 404);
  if (input.user.role !== "admin" && row.teacher_id !== input.user.id) {
    throw new ClassError("无权查看该提交", 403);
  }
  const session = row.session_id
    ? await getPracticeSessionDetailForStudent(row.session_id, row.student_id)
    : null;
  return {
    submission: {
      id: row.id,
      assignment_id: row.assignment_id,
      assignment_title: row.assignment_title,
      class_id: row.class_id,
      class_name: row.class_name,
      submitted_at: toIso(row.submitted_at),
      review_status: row.review_status,
      teacher_feedback: row.teacher_feedback,
      reviewed_at: toIso(row.reviewed_at),
    },
    student: {
      id: row.student_id,
      display_name: row.display_name,
      real_name: row.real_name,
      email: row.email,
    },
    session,
  };
}

export async function reviewSubmission(input: {
  submissionId: string;
  user: AuthUser;
  feedback: unknown;
  grade: boolean;
}): Promise<{
  id: string;
  review_status: string;
  teacher_feedback: string | null;
  reviewed_at: string | null;
}> {
  if (!isUuid(input.submissionId)) throw new ClassError("提交记录不存在", 404);
  const feedback =
    typeof input.feedback === "string" ? input.feedback.trim() : "";
  if (feedback.length > 3000) {
    throw new ClassError("评语不能超过 3000 个字");
  }
  const db = await getDb();
  const rows = await db<{ id: string }[]>`
    SELECT s.id
    FROM assignment_submissions s
    JOIN assignments a ON a.id = s.assignment_id
    JOIN classes c ON c.id = a.class_id
    WHERE s.id = ${input.submissionId}
      AND (${input.user.role === "admin"}::boolean OR c.teacher_id = ${input.user.id})
    LIMIT 1
  `;
  if (!rows[0]) throw new ClassError("提交记录不存在或无权批改", 404);
  const updated = await db<
    {
      id: string;
      review_status: string;
      teacher_feedback: string | null;
      reviewed_at: Date | string | null;
    }[]
  >`
    UPDATE assignment_submissions
    SET teacher_feedback = ${feedback || null},
        review_status = CASE WHEN ${input.grade} THEN 'graded' ELSE review_status END,
        reviewed_by = CASE WHEN ${input.grade} THEN ${input.user.id} ELSE reviewed_by END,
        reviewed_at = CASE WHEN ${input.grade} THEN now() ELSE reviewed_at END,
        updated_at = now()
    WHERE id = ${input.submissionId}
    RETURNING id, review_status, teacher_feedback, reviewed_at
  `;
  const row = updated[0];
  return {
    id: row.id,
    review_status: row.review_status,
    teacher_feedback: row.teacher_feedback,
    reviewed_at: toIso(row.reviewed_at),
  };
}
