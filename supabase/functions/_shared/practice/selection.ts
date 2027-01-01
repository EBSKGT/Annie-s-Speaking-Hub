import type { PracticeQueueItem, PracticeTopic } from "./types.ts";

export function clampTotalQuestions(desired: number, available: number): number {
  if (!Number.isFinite(available) || available <= 0) return 0;
  const max = Math.floor(available);
  const value = Number.isFinite(desired) ? Math.round(desired) : 1;
  return Math.min(Math.max(value, 1), max);
}

export function shuffle<T>(items: T[], rng: () => number = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function availableQuestionCount(
  topics: PracticeTopic[],
  selectedTopicIds: string[],
): number {
  const selected = new Set(selectedTopicIds);
  let total = 0;
  for (const topic of topics) {
    if (!selected.has(topic.id)) continue;
    total += topic.questions.filter((q) => q.text.trim().length > 0).length;
  }
  return total;
}

/**
 * 抽题与排序：
 * 1. 主题大模块随机打乱
 * 2. 同一主题内部问题随机打乱
 * 3. 按主题块拼接，保证同主题问题连续不交错
 * 4. 截取前 totalQuestions 道
 */
export function buildPracticeQueue(
  topics: PracticeTopic[],
  selectedTopicIds: string[],
  totalQuestions: number,
  rng: () => number = Math.random,
): PracticeQueueItem[] {
  const selected = new Set(selectedTopicIds);
  const selectedTopics = topics.filter((topic) => selected.has(topic.id));

  const blocks: PracticeQueueItem[][] = [];
  for (const topic of shuffle(selectedTopics, rng)) {
    const questions = shuffle(
      topic.questions.filter((q) => q.text.trim().length > 0),
      rng,
    );
    if (questions.length === 0) continue;
    blocks.push(
      questions.map((question) => ({
        questionId: question.id,
        questionText: question.text,
        topicId: topic.id,
        topicTitle: topic.title,
      })),
    );
  }

  const merged = blocks.flat();
  const count = clampTotalQuestions(totalQuestions, merged.length);
  return merged.slice(0, count);
}
