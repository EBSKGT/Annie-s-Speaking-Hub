import "server-only";
import { z } from "zod";
import { AiRequestError, requestChatCompletion } from "../ai/client";
import { AiConfigError } from "../ai/config";
import type { SpeakingScore } from "./types";

export class PracticeScoreError extends Error {
  readonly status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = "PracticeScoreError";
    this.status = status;
  }
}

const bandValue = z
  .number()
  .finite()
  .min(0)
  .max(9)
  .transform((value) => Math.round(value * 2) / 2);

const scoreJsonSchema = z.object({
  fluency_coherence: bandValue,
  lexical_resource: bandValue,
  grammatical_range_accuracy: bandValue,
  strengths: z.array(z.string().trim().min(1).max(300)).min(1).max(5),
  weaknesses: z.array(z.string().trim().min(1).max(300)).min(1).max(5),
  improved_version: z.string().trim().min(1).max(4000),
});

function extractJsonObject(content: string): unknown {
  const trimmed = content.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        // fall through
      }
    }
    throw new PracticeScoreError("AI 评分结果不是合法 JSON，请重试", 502);
  }
}

function roundHalf(value: number): number {
  return Math.round(value * 2) / 2;
}

/**
 * 纯文本 AI 评分（不含发音音频评测）：
 * - 流利度与连贯性 / 词汇资源 / 语法多样性与准确性 三项各 0–9（步长 0.5）
 * - 发音固定 null，展示为“待接入音频评测”
 * - 总分由三项均分推导（不含发音）
 * - 提升稿按本次目标分数生成
 */
export async function aiScoreSpeakingAnswer(input: {
  questionText: string;
  transcript: string;
  targetScore: number;
}): Promise<SpeakingScore> {
  const targetScore = input.targetScore;
  const system = [
    "You are an experienced IELTS Speaking examiner and coach.",
    "Evaluate ONLY the provided transcript text for an IELTS Speaking Part 1 answer.",
    "You cannot hear audio, so DO NOT score pronunciation and DO NOT invent pronunciation/intonation/accent feedback.",
    "Score these three criteria from 0 to 9 in steps of 0.5: fluency_coherence, lexical_resource, grammatical_range_accuracy.",
    "Then provide strengths (at most 3, concrete), weaknesses (at most 3, concrete and actionable),",
    `and improved_version: a high-scoring natural spoken English version of the student's answer tailored to their target band ${targetScore} (band ${targetScore} level).`,
    "For Part 1, improved_version should be 2–4 natural spoken sentences (about 40–80 words), keep the student's original ideas, and sound like real spoken English.",
    "Return ONLY a JSON object with exactly these keys:",
    '{"fluency_coherence": number, "lexical_resource": number, "grammatical_range_accuracy": number, "strengths": string[], "weaknesses": string[], "improved_version": string}',
    "Write strengths, weaknesses and improved_version in clear Chinese explanations where helpful; improved_version itself must be English.",
    "No markdown, no comments, no extra keys.",
  ].join("\n");

  const user = [
    `Question: ${input.questionText}`,
    `Target band: ${targetScore}`,
    "Student transcript:",
    input.transcript,
  ].join("\n\n");

  let content: string;
  try {
    content = await requestChatCompletion({
      system,
      user,
      temperature: 0.2,
    });
  } catch (err) {
    if (err instanceof AiConfigError) {
      throw new PracticeScoreError(err.message, 503);
    }
    if (err instanceof AiRequestError) {
      throw new PracticeScoreError(err.message, 502);
    }
    throw new PracticeScoreError(
      `AI 评分失败：${err instanceof Error ? err.message : "未知错误"}`,
      502,
    );
  }

  const raw = extractJsonObject(content);
  const parsed = scoreJsonSchema.safeParse(raw);
  if (!parsed.success) {
    throw new PracticeScoreError(
      `AI 评分结果格式不正确：${parsed.error.issues[0]?.message ?? "字段缺失"}`,
      502,
    );
  }
  const data = parsed.data;
  const overall = roundHalf(
    (data.fluency_coherence +
      data.lexical_resource +
      data.grammatical_range_accuracy) /
      3,
  );

  return {
    criteria: {
      fluency_coherence: data.fluency_coherence,
      lexical_resource: data.lexical_resource,
      grammatical_range_accuracy: data.grammatical_range_accuracy,
      pronunciation: null,
    },
    overall,
    overall_excludes_pronunciation: true,
    strengths: data.strengths,
    weaknesses: data.weaknesses,
    improved_version: data.improved_version,
    target_score: targetScore,
  };
}
