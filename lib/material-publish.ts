import "server-only";
import { getDb } from "./db";
import { getMaterialById } from "./materials";
import {
  formatDraftErrors,
  normalizeDraftText,
  parseDraftSchema,
  type ParseDraft,
} from "./parse-types";

export class MaterialPublishError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "MaterialPublishError";
    this.status = status;
  }
}

export type PublishSummary = {
  material_id: string;
  part: 1 | 2 | 3;
  year: number;
  quarter: number;
  draft: ParseDraft;
  counts: {
    topics_created: number;
    topics_updated: number;
    questions_created: number;
    questions_skipped: number;
    corpus_created: number;
    corpus_skipped: number;
    handouts_created: number;
    handouts_skipped: number;
  };
};

/**
 * 教师确认发布：把（可能编辑过的）统一 JSON 草稿写入
 * topics / questions / corpus_items / handouts，并把原文件标记为 confirmed。
 *
 * 去重追加策略：
 * - 主题按 part + 归一化标题匹配；已存在则更新 year/quarter（同一主题重现），保留 first_seen_*
 * - 题目按 topic + 归一化题目文本去重，不删除历史题目
 * - 语料按 question + 归一化内容去重追加
 * - 讲义按 file_id + 标题 + 内容去重追加
 */
export async function publishMaterialDraft(input: {
  materialId: string;
  draftInput: unknown;
  actorId: number;
}): Promise<PublishSummary> {
  const material = await getMaterialById(input.materialId);
  if (!material) throw new MaterialPublishError("材料不存在", 404);
  if (!material.is_original) {
    throw new MaterialPublishError(
      "拆分件不能直接发布，请在原文件上执行解析与发布",
      400,
    );
  }
  if (material.parse_status === "parsing") {
    throw new MaterialPublishError("该文件正在解析中，请等待解析完成", 409);
  }
  if (
    material.parse_status !== "parsed" &&
    material.parse_status !== "confirmed"
  ) {
    throw new MaterialPublishError("请先完成 AI 解析后再确认发布", 400);
  }

  const validated = parseDraftSchema.safeParse(input.draftInput);
  if (!validated.success) {
    throw new MaterialPublishError(
      `发布内容格式不正确：${formatDraftErrors(validated.error)}`,
      400,
    );
  }
  const draft = validated.data;

  const part = material.part;
  const year = draft.year ?? material.year;
  const quarter = draft.quarter ?? material.quarter;
  const region = draft.region;

  const hasAnyQuestion = draft.topics.some(
    (topic) => topic.questions.length > 0,
  );
  if (!hasAnyQuestion) {
    throw new MaterialPublishError(
      "至少需要保留 1 道题目才能发布到题库",
      400,
    );
  }

  const resolvedDraft: ParseDraft = {
    ...draft,
    part,
    year,
    quarter: quarter as 1 | 2 | 3,
    region,
  };

  const db = await getDb();

  const summary = await db.begin(async (tx) => {
    const existingTopics = await tx<{ id: string; title: string }[]>`
      SELECT id, title FROM topics WHERE part = ${part}
    `;
    const topicMap = new Map<string, string>();
    for (const row of existingTopics) {
      topicMap.set(normalizeDraftText(row.title), row.id);
    }

    let topicsCreated = 0;
    let topicsUpdated = 0;
    let questionsCreated = 0;
    let questionsSkipped = 0;
    let corpusCreated = 0;
    let corpusSkipped = 0;
    let handoutsCreated = 0;
    let handoutsSkipped = 0;

    const publishedTopicIds: (string | null)[] = [];
    const publishedQuestionIds: (string | null)[][] = [];

    for (const topic of draft.topics) {
      const key = normalizeDraftText(topic.title);
      if (!key) {
        publishedTopicIds.push(null);
        publishedQuestionIds.push([]);
        continue;
      }

      let topicId = topicMap.get(key) ?? null;
      if (topicId) {
        await tx`
          UPDATE topics
          SET year = ${year},
              quarter = ${quarter},
              region = CASE WHEN region = 'unspecified' THEN ${region} ELSE region END,
              updated_at = now()
          WHERE id = ${topicId}
        `;
        topicsUpdated += 1;
      } else {
        const inserted = await tx<{ id: string }[]>`
          INSERT INTO topics (
            part, year, quarter, region, title, first_seen_year, first_seen_quarter, extra
          )
          VALUES (
            ${part}, ${year}, ${quarter}, ${region}, ${topic.title.trim()},
            ${year}, ${quarter}, ${tx.json({
              source: "material_parse",
              material_id: material.id,
            })}
          )
          RETURNING id
        `;
        topicId = inserted[0].id;
        topicMap.set(key, topicId);
        topicsCreated += 1;
      }
      publishedTopicIds.push(topicId);

      const existingQuestions = await tx<
        { id: string; question_text: string | null }[]
      >`
        SELECT id, question_text FROM questions WHERE topic_id = ${topicId}
      `;
      const questionMap = new Map<string, string>();
      for (const row of existingQuestions) {
        if (row.question_text) {
          questionMap.set(normalizeDraftText(row.question_text), row.id);
        }
      }

      const topicQuestionIds: (string | null)[] = [];
      for (const question of topic.questions) {
        const qKey = normalizeDraftText(question.text);
        if (!qKey) {
          topicQuestionIds.push(null);
          continue;
        }

        let questionId = questionMap.get(qKey) ?? null;
        if (questionId) {
          questionsSkipped += 1;
        } else {
          const insertedQuestion = await tx<{ id: string }[]>`
            INSERT INTO questions (
              part, material_id, topic_id, question_text, topic, region, status,
              first_seen_year, first_seen_quarter, last_seen_year, last_seen_quarter,
              created_by, confirmed_by, confirmed_at
            )
            VALUES (
              ${part}, ${material.id}, ${topicId}, ${question.text.trim()},
              ${topic.title.trim()}, ${region}, 'published',
              ${year}, ${quarter}, ${year}, ${quarter},
              ${input.actorId}, ${input.actorId}, now()
            )
            RETURNING id
          `;
          questionId = insertedQuestion[0].id;
          questionMap.set(qKey, questionId);
          questionsCreated += 1;
        }
        topicQuestionIds.push(questionId);

        if (question.corpus.length > 0) {
          const existingCorpus = await tx<{ content: string }[]>`
            SELECT content FROM corpus_items WHERE question_id = ${questionId}
          `;
          const corpusSet = new Set(
            existingCorpus.map((item) => normalizeDraftText(item.content)),
          );
          for (const corpusItem of question.corpus) {
            const cKey = normalizeDraftText(corpusItem);
            if (!cKey) continue;
            if (corpusSet.has(cKey)) {
              corpusSkipped += 1;
              continue;
            }
            await tx`
              INSERT INTO corpus_items (question_id, content, uploader, origin, material_id)
              VALUES (${questionId}, ${corpusItem.trim()}, 'AI', 'ai', ${material.id})
            `;
            corpusSet.add(cKey);
            corpusCreated += 1;
          }
        }
      }
      publishedQuestionIds.push(topicQuestionIds);
    }

    const existingHandouts = await tx<
      { title: string; content: string | null }[]
    >`
      SELECT title, content FROM handouts WHERE file_id = ${material.id}
    `;
    const handoutSet = new Set(
      existingHandouts.map(
        (item) =>
          `${normalizeDraftText(item.title)}|${normalizeDraftText(
            item.content ?? "",
          )}`,
      ),
    );

    for (const handout of draft.handouts) {
      const hKey = `${normalizeDraftText(handout.title)}|${normalizeDraftText(
        handout.content,
      )}`;
      if (handoutSet.has(hKey)) {
        handoutsSkipped += 1;
        continue;
      }

      let topicId: string | null = null;
      let questionId: string | null = null;
      if (
        handout.topic_index !== null &&
        handout.topic_index < publishedTopicIds.length
      ) {
        topicId = publishedTopicIds[handout.topic_index] ?? null;
        if (topicId && handout.question_index !== null) {
          questionId =
            publishedQuestionIds[handout.topic_index]?.[
              handout.question_index
            ] ?? null;
        }
      }

      await tx`
        INSERT INTO handouts (
          title, content, file_id, topic_id, question_id, uploader, origin
        )
        VALUES (
          ${handout.title.trim()}, ${handout.content.trim()}, ${material.id},
          ${topicId}, ${questionId}, 'AI', 'ai'
        )
      `;
      handoutSet.add(hKey);
      handoutsCreated += 1;
    }

    await tx`
      UPDATE materials
      SET year = ${year},
          quarter = ${quarter},
          parsed_data = ${tx.json(resolvedDraft)},
          parse_status = 'confirmed',
          parse_error = NULL,
          parsed_at = COALESCE(parsed_at, now()),
          parsed_by = COALESCE(parsed_by, ${input.actorId}),
          confirmed_at = now(),
          confirmed_by = ${input.actorId},
          updated_at = now()
      WHERE id = ${material.id}
    `;
    await tx`
      UPDATE materials
      SET year = ${year}, quarter = ${quarter}, updated_at = now()
      WHERE parent_id = ${material.id}
    `;

    return {
      material_id: material.id,
      part,
      year,
      quarter,
      draft: resolvedDraft,
      counts: {
        topics_created: topicsCreated,
        topics_updated: topicsUpdated,
        questions_created: questionsCreated,
        questions_skipped: questionsSkipped,
        corpus_created: corpusCreated,
        corpus_skipped: corpusSkipped,
        handouts_created: handoutsCreated,
        handouts_skipped: handoutsSkipped,
      },
    };
  });

  return summary;
}
