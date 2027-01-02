import { getDb } from "../db.ts";
import type {
  PracticeTopic,
  PracticeTopicGroup,
  PracticeTopicsResponse,
  Season,
} from "./types.ts";

function seasonFromDate(date: Date): Season {
  const month = date.getUTCMonth() + 1;
  const quarter = month <= 4 ? 1 : month <= 8 ? 2 : 3;
  return { year: date.getUTCFullYear(), quarter: quarter as Season["quarter"] };
}

export function previousSeason(season: Season): Season {
  if (season.quarter === 1) {
    return { year: season.year - 1, quarter: 3 };
  }
  if (season.quarter === 2) {
    return { year: season.year, quarter: 1 };
  }
  return { year: season.year, quarter: 2 };
}

function parseSeason(value: unknown): Season | null {
  if (!value || typeof value !== "object") return null;
  const record = value as { year?: unknown; quarter?: unknown };
  const year = Number(record.year);
  const quarter = Number(record.quarter);
  if (!Number.isInteger(year)) return null;
  if (!(quarter === 1 || quarter === 2 || quarter === 3)) return null;
  return { year, quarter: quarter as Season["quarter"] };
}

export async function getCurrentSeason(): Promise<Season> {
  const db = await getDb();
  const rows = await db<{ value: unknown }[]>`
    SELECT value FROM app_settings WHERE key = 'current_season' LIMIT 1
  `;
  const saved = parseSeason(rows[0]?.value);
  if (saved) return saved;
  return seasonFromDate(new Date());
}

type TopicQuestionDbRow = {
  topic_id: string;
  topic_title: string;
  topic_part: number;
  topic_year: number;
  topic_quarter: number;
  question_id: string | null;
  question_text: string | null;
};

/**
 * 学生练习只读取 topics / questions：
 * - P1：parts=[1]；P2+P3 合并练习：parts=[2,3]
 * - 当季新题：topics.year/quarter = current_season
 * - 上季老题：topics.year/quarter = previous_season
 * - 其他历史季度不返回
 * - 不查询 corpus_items / handouts
 */
export async function loadPracticeTopics(
  parts: number[] = [1],
): Promise<PracticeTopicsResponse> {
  const current = await getCurrentSeason();
  const previous = previousSeason(current);
  const db = await getDb();
  const responsePart = parts.includes(2) || parts.includes(3) ? 2 : 1;

  const rows = await db<TopicQuestionDbRow[]>`
    SELECT t.id AS topic_id,
           t.title AS topic_title,
           t.part AS topic_part,
           t.year AS topic_year,
           t.quarter AS topic_quarter,
           q.id AS question_id,
           btrim(q.question_text) AS question_text
    FROM topics t
    JOIN questions q
      ON q.topic_id = t.id
     AND q.question_text IS NOT NULL
     AND btrim(q.question_text) <> ''
    WHERE t.part = ANY(${parts}::int[])
      AND (
        (t.year = ${current.year} AND t.quarter = ${current.quarter})
        OR (t.year = ${previous.year} AND t.quarter = ${previous.quarter})
      )
    ORDER BY t.created_at DESC, t.id ASC, q.created_at ASC, q.id ASC
  `;

  const groupTopics = (
    season: Season,
  ): PracticeTopic[] => {
    const map = new Map<string, PracticeTopic>();
    for (const row of rows) {
      if (row.topic_year !== season.year || row.topic_quarter !== season.quarter) {
        continue;
      }
      if (!row.question_id || !row.question_text) continue;
      let topic = map.get(row.topic_id);
      if (!topic) {
        topic = {
          id: row.topic_id,
          title: row.topic_title,
          part: row.topic_part === 2 ? 2 : row.topic_part === 3 ? 3 : 1,
          year: row.topic_year,
          quarter: row.topic_quarter,
          questions: [],
        };
        map.set(row.topic_id, topic);
      }
      topic.questions.push({
        id: row.question_id,
        text: row.question_text,
      });
    }
    return Array.from(map.values());
  };

  const groups: PracticeTopicGroup[] = [
    { key: "current", label: "当季新题", topics: groupTopics(current) },
    { key: "previous", label: "上季老题", topics: groupTopics(previous) },
  ];

  return {
    part: responsePart,
    current_season: current,
    previous_season: previous,
    groups,
  };
}
