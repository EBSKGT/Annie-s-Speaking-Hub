import "server-only";
import {
  aiExtractSchema,
  formatDraftErrors,
  type ParseDraft,
} from "../parse-types";
import { requestChatCompletion } from "./client";

export class AiParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiParseError";
  }
}

const SYSTEM_PROMPT = `你是雅思口语题库整理助手。请从老师提供的材料中提取主题、题目、参考语料和讲义，并且只输出一个 JSON 对象，不要输出 Markdown 代码块标记，也不要输出任何解释文字。

JSON 结构必须严格符合：
{
  "region": "mainland" | "overseas" | "unspecified",
  "topics": [
    {
      "title": "主题标题（保留原文，如英文 Describe a person）",
      "questions": [
        { "text": "题目原文", "corpus": ["参考语料/参考答案要点"] }
      ]
    }
  ],
  "handouts": [
    {
      "title": "讲义标题",
      "content": "讲义正文",
      "topic_index": 0,
      "question_index": 0
    }
  ]
}

规则：
1. 忠实保留材料原文语言与拼写，不要编造材料中不存在的题目或语料；没有语料时 corpus 填 []。
2. 没有讲义时 handouts 填 []；topic_index / question_index 表示讲义关联的主题/题目下标（从 0 开始），没有明确关联时填 null。
3. 材料中若有多个主题，按主题归类；避免重复题目，同一题只保留一次。
4. region 无法判断时填 "unspecified"。`;

function extractJsonObject(raw: string): unknown {
  let text = raw.trim();
  text = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    return JSON.parse(text);
  } catch {
    const first = text.indexOf("{");
    const last = text.lastIndexOf("}");
    if (first >= 0 && last > first) {
      try {
        return JSON.parse(text.slice(first, last + 1));
      } catch {
        // fallthrough
      }
    }
    throw new AiParseError("AI 返回的内容不是合法 JSON，无法生成拆分草稿");
  }
}

export async function aiParseMaterialText(input: {
  title: string;
  part: number;
  year: number;
  quarter: number;
  filename: string;
  text: string;
}): Promise<ParseDraft> {
  const part = (input.part === 2 ? 2 : input.part === 3 ? 3 : 1) as 1 | 2 | 3;
  const quarter = (input.quarter === 2 ? 2 : input.quarter === 3 ? 3 : 1) as
    | 1
    | 2
    | 3;

  const userPrompt = [
    `材料标题：${input.title}`,
    `文件名：${input.filename}`,
    `题型：P${part}`,
    `适用季度：${input.year} Q${quarter}`,
    "",
    "以下是材料正文：",
    input.text,
  ].join("\n");

  const raw = await requestChatCompletion({
    system: SYSTEM_PROMPT,
    user: userPrompt,
  });

  const parsedJson = extractJsonObject(raw);
  const validated = aiExtractSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new AiParseError(
      `AI 返回的 JSON 结构不符合要求：${formatDraftErrors(validated.error)}`,
    );
  }

  return {
    part,
    year: input.year,
    quarter,
    region: validated.data.region,
    topics: validated.data.topics,
    handouts: validated.data.handouts,
  };
}
