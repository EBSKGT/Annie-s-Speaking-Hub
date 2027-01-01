import { defineFunction, fail, json, type Handler } from "../_shared/http.ts";
import { isDbNotConfiguredError } from "../_shared/db.ts";
import {
  getTopicWithQuestions,
  listCorpusByQuestion,
  listHandouts,
  listTopics,
} from "../_shared/learning.ts";
import { isUuid } from "../_shared/materials.ts";

const handlers: Record<string, Handler> = {
  topics_list: async (payload, ctx) => {
    await ctx.authorize(["student", "teacher", "admin"]);

    const partRaw: string | undefined = payload.query.part;
    const yearRaw: string | undefined = payload.query.year;
    const quarterRaw: string | undefined = payload.query.quarter;

    const part = partRaw === undefined ? null : Number(partRaw);
    const year = yearRaw === undefined ? null : Number(yearRaw);
    const quarter = quarterRaw === undefined ? null : Number(quarterRaw);

    if (part !== null && !(part === 1 || part === 2 || part === 3)) {
      return fail("part 参数不正确", 400);
    }
    if (year !== null && !Number.isInteger(year)) {
      return fail("year 参数不正确", 400);
    }
    if (
      quarter !== null &&
      !(quarter === 1 || quarter === 2 || quarter === 3)
    ) {
      return fail("quarter 参数不正确", 400);
    }

    try {
      const topics = await listTopics({ part, year, quarter });
      return json({ topics });
    } catch (err) {
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[topics GET]", err);
      return fail("服务器出错了，请稍后再试", 500);
    }
  },

  topic_detail: async (payload, ctx) => {
    await ctx.authorize(["student", "teacher", "admin"]);

    const id = payload.params.id;
    if (!isUuid(id)) {
      return fail("主题 ID 不正确", 400);
    }

    try {
      const result = await getTopicWithQuestions(id);
      if (!result) {
        return fail("主题不存在", 404);
      }
      return json(result);
    } catch (err) {
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[topics id GET]", err);
      return fail("服务器出错了，请稍后再试", 500);
    }
  },

  handouts_list: async (payload, ctx) => {
    await ctx.authorize(["student", "teacher", "admin"]);

    const topicId: string | undefined = payload.query.topic_id;
    const questionId: string | undefined = payload.query.question_id;

    if (topicId && !isUuid(topicId)) {
      return fail("topic_id 参数不正确", 400);
    }
    if (questionId && !isUuid(questionId)) {
      return fail("question_id 参数不正确", 400);
    }

    try {
      const handouts = await listHandouts({
        topic_id: topicId,
        question_id: questionId,
      });
      return json({ handouts });
    } catch (err) {
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[handouts GET]", err);
      return fail("服务器出错了，请稍后再试", 500);
    }
  },

  corpus_list: async (payload, ctx) => {
    await ctx.authorize(["student", "teacher", "admin"]);

    const id = payload.params.id;
    if (!isUuid(id)) {
      return fail("题目 ID 不正确", 400);
    }

    try {
      const corpusItems = await listCorpusByQuestion(id);
      return json({ corpus_items: corpusItems });
    } catch (err) {
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[question corpus GET]", err);
      return fail("服务器出错了，请稍后再试", 500);
    }
  },
};

Deno.serve(defineFunction(handlers, "learning"));
