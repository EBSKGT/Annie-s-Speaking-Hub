import "server-only";
import { getDb } from "./db";
import { isUuid } from "./materials";
import type { MaterialOrigin, MaterialPart } from "./material-rules";

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

export type TopicRow = {
  id: string;
  part: MaterialPart;
  year: number;
  quarter: number;
  title: string;
  question_count: number;
  created_at: string;
};

export type QuestionRow = {
  id: string;
  topic_id: string | null;
  question_text: string | null;
  material_id: string | null;
  created_at: string;
};

export type CorpusItemRow = {
  id: string;
  question_id: string;
  content: string;
  uploader: string;
  origin: MaterialOrigin;
  material_id: string | null;
  created_at: string;
};

export type HandoutRow = {
  id: string;
  title: string;
  content: string | null;
  file_id: string | null;
  topic_id: string | null;
  question_id: string | null;
  uploader: string;
  origin: MaterialOrigin;
  created_at: string;
};

type TopicDbRow = {
  id: string;
  part: number;
  year: number;
  quarter: number;
  title: string;
  question_count: number;
  created_at: Date | string;
};

function mapTopicRow(row: TopicDbRow): TopicRow {
  return {
    id: row.id,
    part: (row.part === 2 ? 2 : row.part === 3 ? 3 : 1) as MaterialPart,
    year: row.year,
    quarter: row.quarter,
    title: row.title,
    question_count: Number(row.question_count ?? 0),
    created_at: toIso(row.created_at),
  };
}

export async function listTopics(filters?: {
  part?: number | null;
  year?: number | null;
  quarter?: number | null;
}): Promise<TopicRow[]> {
  const db = await getDb();
  const part = filters?.part ?? null;
  const year = filters?.year ?? null;
  const quarter = filters?.quarter ?? null;
  const rows = await db<TopicDbRow[]>`
    SELECT t.id, t.part, t.year, t.quarter, t.title, t.created_at,
           (SELECT count(*)::int FROM questions q WHERE q.topic_id = t.id) AS question_count
    FROM topics t
    WHERE (${part}::int IS NULL OR t.part = ${part})
      AND (${year}::int IS NULL OR t.year = ${year})
      AND (${quarter}::int IS NULL OR t.quarter = ${quarter})
    ORDER BY t.year DESC, t.quarter DESC, t.part ASC, t.created_at DESC
  `;
  return rows.map(mapTopicRow);
}

export async function getTopicWithQuestions(id: string): Promise<{
  topic: TopicRow;
  questions: QuestionRow[];
} | null> {
  if (!isUuid(id)) return null;
  const db = await getDb();
  const topicRows = await db<TopicDbRow[]>`
    SELECT t.id, t.part, t.year, t.quarter, t.title, t.created_at,
           (SELECT count(*)::int FROM questions q WHERE q.topic_id = t.id) AS question_count
    FROM topics t
    WHERE t.id = ${id}
    LIMIT 1
  `;
  if (!topicRows[0]) return null;

  const questionRows = await db<
    {
      id: string;
      topic_id: string | null;
      question_text: string | null;
      material_id: string | null;
      created_at: Date | string;
    }[]
  >`
    SELECT id, topic_id, question_text, material_id, created_at
    FROM questions
    WHERE topic_id = ${id}
    ORDER BY created_at ASC, id ASC
  `;

  return {
    topic: mapTopicRow(topicRows[0]),
    questions: questionRows.map((row) => ({
      ...row,
      created_at: toIso(row.created_at),
    })),
  };
}

export async function listCorpusByQuestion(
  questionId: string,
): Promise<CorpusItemRow[]> {
  if (!isUuid(questionId)) return [];
  const db = await getDb();
  const rows = await db<
    {
      id: string;
      question_id: string;
      content: string;
      uploader: string;
      origin: string;
      material_id: string | null;
      created_at: Date | string;
    }[]
  >`
    SELECT id, question_id, content, uploader, origin, material_id, created_at
    FROM corpus_items
    WHERE question_id = ${questionId}
    ORDER BY created_at ASC, id ASC
  `;
  return rows.map((row) => ({
    id: row.id,
    question_id: row.question_id,
    content: row.content,
    uploader: row.uploader,
    origin: (row.origin === "ai" ? "ai" : "human") as MaterialOrigin,
    material_id: row.material_id,
    created_at: toIso(row.created_at),
  }));
}

export async function listHandouts(filters?: {
  topic_id?: string | null;
  question_id?: string | null;
}): Promise<HandoutRow[]> {
  const db = await getDb();
  const topicId =
    filters?.topic_id && isUuid(filters.topic_id) ? filters.topic_id : null;
  const questionId =
    filters?.question_id && isUuid(filters.question_id)
      ? filters.question_id
      : null;
  const rows = await db<
    {
      id: string;
      title: string;
      content: string | null;
      file_id: string | null;
      topic_id: string | null;
      question_id: string | null;
      uploader: string;
      origin: string;
      created_at: Date | string;
    }[]
  >`
    SELECT id, title, content, file_id, topic_id, question_id, uploader, origin, created_at
    FROM handouts
    WHERE (${topicId}::uuid IS NULL OR topic_id = ${topicId}::uuid)
      AND (${questionId}::uuid IS NULL OR question_id = ${questionId}::uuid)
    ORDER BY created_at DESC, id DESC
  `;
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    content: row.content,
    file_id: row.file_id,
    topic_id: row.topic_id,
    question_id: row.question_id,
    uploader: row.uploader,
    origin: (row.origin === "ai" ? "ai" : "human") as MaterialOrigin,
    created_at: toIso(row.created_at),
  }));
}
