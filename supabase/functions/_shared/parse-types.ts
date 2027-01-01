import { z } from "npm:zod@4.6.7";

export const DRAFT_REGIONS = [
  { value: "mainland", label: "中国大陆" },
  { value: "overseas", label: "海外" },
  { value: "unspecified", label: "不限/未标注" },
] as const;

export type DraftRegion = (typeof DRAFT_REGIONS)[number]["value"];

export const draftQuestionSchema = z.object({
  text: z.string().trim().min(1, "题目内容不能为空"),
  corpus: z.array(z.string().trim().min(1)).default([]),
});

export const draftTopicSchema = z.object({
  title: z.string().trim().min(1, "主题标题不能为空"),
  questions: z.array(draftQuestionSchema).default([]),
});

export const draftHandoutSchema = z.object({
  title: z.string().trim().min(1, "讲义标题不能为空"),
  content: z.string().trim().min(1, "讲义内容不能为空"),
  topic_index: z.number().int().min(0).nullable().default(null),
  question_index: z.number().int().min(0).nullable().default(null),
});

/** AI 原始返回：只包含内容，part/year/quarter 由材料信息覆盖 */
export const aiExtractSchema = z.object({
  region: z.enum(["mainland", "overseas", "unspecified"]).catch("unspecified"),
  topics: z.array(draftTopicSchema).default([]),
  handouts: z.array(draftHandoutSchema).default([]),
});

/** 教师确认发布的统一 JSON 草稿 */
export const parseDraftSchema = z.object({
  part: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  year: z.number().int().min(2000).max(2100).nullable().default(null),
  quarter: z
    .union([z.literal(1), z.literal(2), z.literal(3)])
    .nullable()
    .default(null),
  region: z.enum(["mainland", "overseas", "unspecified"]).default("unspecified"),
  topics: z.array(draftTopicSchema).default([]),
  handouts: z.array(draftHandoutSchema).default([]),
});

export type ParseDraft = z.infer<typeof parseDraftSchema>;
export type ParseDraftTopic = z.infer<typeof draftTopicSchema>;
export type ParseDraftQuestion = z.infer<typeof draftQuestionSchema>;
export type ParseDraftHandout = z.infer<typeof draftHandoutSchema>;

export function normalizeDraftText(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

export function formatDraftErrors(error: z.ZodError): string {
  const first = error.issues[0];
  if (!first) return "内容格式不正确";
  const path = first.path.length ? first.path.join(".") : "";
  return path ? `${path}：${first.message}` : first.message;
}

export function createEmptyDraft(input: {
  part: 1 | 2 | 3;
  year: number;
  quarter: 1 | 2 | 3;
}): ParseDraft {
  return {
    part: input.part,
    year: input.year,
    quarter: input.quarter,
    region: "unspecified",
    topics: [],
    handouts: [],
  };
}

export function hasQuestionContent(draft: ParseDraft): boolean {
  return draft.topics.some((topic) => topic.questions.length > 0);
}

export function hasCorpusContent(draft: ParseDraft): boolean {
  return draft.topics.some((topic) =>
    topic.questions.some((question) => question.corpus.length > 0),
  );
}

export function hasHandoutContent(draft: ParseDraft): boolean {
  return draft.handouts.length > 0;
}

/** 拆分件：仅题目（不含语料，保证学生端题库层级隔离） */
export function buildQuestionSplit(draft: ParseDraft) {
  return {
    part: draft.part,
    year: draft.year,
    quarter: draft.quarter,
    region: draft.region,
    topics: draft.topics
      .map((topic) => ({
        title: topic.title,
        questions: topic.questions.map((question) => ({ text: question.text })),
      }))
      .filter((topic) => topic.questions.length > 0),
  };
}

/** 拆分件：语料/参考答案 */
export function buildCorpusSplit(draft: ParseDraft) {
  return {
    part: draft.part,
    year: draft.year,
    quarter: draft.quarter,
    region: draft.region,
    topics: draft.topics
      .map((topic) => ({
        title: topic.title,
        questions: topic.questions
          .filter((question) => question.corpus.length > 0)
          .map((question) => ({
            text: question.text,
            corpus: question.corpus,
          })),
      }))
      .filter((topic) => topic.questions.length > 0),
  };
}

/** 拆分件：讲义 */
export function buildHandoutSplit(draft: ParseDraft) {
  return {
    part: draft.part,
    year: draft.year,
    quarter: draft.quarter,
    region: draft.region,
    handouts: draft.handouts,
  };
}

export function getDraftRegionLabel(region: string): string {
  return (
    DRAFT_REGIONS.find((item) => item.value === region)?.label ?? region
  );
}
