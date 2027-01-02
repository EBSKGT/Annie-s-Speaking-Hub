import { randomUUID } from "node:crypto";
import { defineFunction, fail, json, type Handler } from "../_shared/http.ts";
import { isDbNotConfiguredError } from "../_shared/db.ts";
import { getAiMissingEnv } from "../_shared/ai/config.ts";
import { getSttMissingEnv } from "../_shared/stt/client.ts";
import { handlePracticeApiError } from "../_shared/practice/api-errors.ts";
import { loadPracticeTopics } from "../_shared/practice/data.ts";
import {
  PracticeSessionError,
  abandonPracticeSession,
  completePracticeSession,
  confirmAnswerAudio,
  createPracticeSession,
  getAnswerForAudioUpload,
  getLatestDraftSummary,
  getPracticeSessionDetail,
  isTargetScore,
  listPracticeHistory,
  skipAnswer,
  updateAnswerTranscript,
  updateSessionProgress,
} from "../_shared/practice/sessions.ts";
import {
  RECORDING_MAX_SIZE,
  createRecordingUploadTarget,
  recordingObjectExists,
} from "../_shared/supabase/storage.ts";

const MAX_ITEMS = 100;

const AUDIO_MIME_EXT: Record<string, string> = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "mp4",
  "audio/m4a": "m4a",
  "audio/x-m4a": "m4a",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/aac": "aac",
};

function normalizeMime(value: unknown): string {
  return typeof value === "string"
    ? value.split(";")[0].trim().toLowerCase()
    : "";
}

const handlers: Record<string, Handler> = {
  topics: async (payload, ctx) => {
    await ctx.authorize(["student", "teacher", "admin"]);

    const partRaw: string | undefined = payload.query.part;
    const parts =
      partRaw === undefined || partRaw === "1"
        ? [1]
        : ["2", "3", "2,3", "p2p3"].includes(partRaw)
          ? [2, 3]
          : null;
    if (!parts) {
      return fail("仅支持 P1 或 P2+P3 练习", 400);
    }

    try {
      const data = await loadPracticeTopics(parts);
      return json(data);
    } catch (err) {
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[practice topics GET]", err);
      return fail("加载练习题目失败，请稍后再试", 500);
    }
  },

  /** 服务端配置状态（只返回缺失的变量名，不暴露密钥） */
  config_status: async (_payload, ctx) => {
    await ctx.authorize(["student", "teacher", "admin"]);
    const sttMissing = getSttMissingEnv();
    const aiMissing = getAiMissingEnv();
    return json({
      stt: { configured: sttMissing.length === 0, missing: sttMissing },
      ai: { configured: aiMissing.length === 0, missing: aiMissing },
    });
  },

  /** 已完成做题记录列表 */
  history_list: async (_payload, ctx) => {
    const user = await ctx.authorize(["student", "teacher", "admin"]);
    try {
      const items = await listPracticeHistory(user.id);
      return json({ items });
    } catch (err) {
      return handlePracticeApiError(err, "practice history GET");
    }
  },

  /** 查询当前用户最近的未完成自由练习草稿（part=1 为 P1，part=2/3 为 P2+P3 合并） */
  session_latest: async (payload, ctx) => {
    const user = await ctx.authorize(["student", "teacher", "admin"]);
    const partRaw = payload.query.part;
    const part: 1 | 2 | 3 = partRaw === "2" || partRaw === "3" ? 2 : 1;

    try {
      const draft = await getLatestDraftSummary(user.id, part);
      return json({ draft });
    } catch (err) {
      return handlePracticeApiError(err, "practice sessions GET");
    }
  },

  /** 开始练习：创建 in_progress 场次与逐题作答记录，返回 session_id */
  session_create: async (payload, ctx) => {
    const user = await ctx.authorize(["student", "teacher", "admin"]);
    const body = payload.body;

    if (body.part !== 1 && body.part !== 2 && body.part !== 3) {
      return fail("仅支持 P1 或 P2+P3 练习", 400);
    }
    const targetScoreRaw = body.target_score;
    if (!isTargetScore(targetScoreRaw)) {
      return fail("目标分数需为 0–9 之间、步长 0.5 的数值", 400);
    }
    const items = body.items;
    if (
      !Array.isArray(items) ||
      items.length === 0 ||
      items.length > MAX_ITEMS
    ) {
      return fail("练习题目列表不正确", 400);
    }

    const questionIds: string[] = [];
    for (const raw of items) {
      if (!raw || typeof raw !== "object") {
        return fail("题目数据不正确", 400);
      }
      const item = raw as { question_id?: unknown };
      if (typeof item.question_id !== "string") {
        return fail("题目 ID 不正确", 400);
      }
      questionIds.push(item.question_id);
    }

    try {
      const result = await createPracticeSession({
        studentId: user.id,
        targetScore: targetScoreRaw,
        questionIds,
        part: body.part === 1 ? 1 : 2,
      });
      return json(
        {
          ok: true,
          session_id: result.sessionId,
          total_questions: questionIds.length,
        },
        201,
      );
    } catch (err) {
      if (err instanceof PracticeSessionError) {
        return fail(err.message, err.status);
      }
      return handlePracticeApiError(err, "practice sessions POST");
    }
  },

  session_detail: async (payload, ctx) => {
    const user = await ctx.authorize(["student", "teacher", "admin"]);
    const id = payload.params.id;

    try {
      const detail = await getPracticeSessionDetail(id, user.id);
      if (!detail) {
        return fail("练习不存在或无权访问", 404);
      }
      return json(detail);
    } catch (err) {
      return handlePracticeApiError(err, "practice session GET");
    }
  },

  session_update: async (payload, ctx) => {
    const user = await ctx.authorize(["student", "teacher", "admin"]);
    const id = payload.params.id;
    const body = payload.body;

    try {
      if (body.action === "progress") {
        const currentIndex = Number(body.current_index);
        if (!Number.isInteger(currentIndex) || currentIndex < 0) {
          return fail("当前题号不正确", 400);
        }
        await updateSessionProgress({
          userId: user.id,
          sessionId: id,
          currentIndex,
        });
        return json({ ok: true });
      }
      if (body.action === "complete") {
        await completePracticeSession({ userId: user.id, sessionId: id });
        return json({ ok: true });
      }
      if (body.action === "abandon") {
        await abandonPracticeSession({ userId: user.id, sessionId: id });
        return json({ ok: true });
      }
      return fail("不支持的操作", 400);
    } catch (err) {
      return handlePracticeApiError(err, "practice session PATCH");
    }
  },

  /** 更新口语稿（保存草稿/确认）或跳过本题 */
  answer_update: async (payload, ctx) => {
    const user = await ctx.authorize(["student", "teacher", "admin"]);
    const { id, answerId } = payload.params;
    const body = payload.body;

    try {
      if (body.action === "skip") {
        const answer = await skipAnswer({
          userId: user.id,
          sessionId: id,
          answerId,
        });
        return json({ ok: true, answer });
      }

      if (typeof body.transcript_final !== "string") {
        return fail("口语稿内容不正确", 400);
      }
      if (body.confirm !== undefined && typeof body.confirm !== "boolean") {
        return fail("确认状态不正确", 400);
      }
      const answer = await updateAnswerTranscript({
        userId: user.id,
        sessionId: id,
        answerId,
        text: body.transcript_final,
        confirm: body.confirm === true,
      });
      return json({ ok: true, answer });
    } catch (err) {
      return handlePracticeApiError(err, "practice answer PATCH");
    }
  },

  /**
   * 录音上传两步流程（避免经过应用服务器的大文件请求）：
   * 1. action=prepare：校验权限与参数，返回 Supabase Storage 签名上传地址
   * 2. 浏览器直接 PUT 到签名地址
   * 3. action=confirm：校验对象已存在后写入 practice_answers
   */
  answer_audio: async (payload, ctx) => {
    const user = await ctx.authorize(["student", "teacher", "admin"]);
    const { id, answerId } = payload.params;
    const body = payload.body;

    const mime = normalizeMime(body.mime);
    const ext = AUDIO_MIME_EXT[mime];
    if (!ext) {
      return fail("录音格式不支持，请使用支持录音的浏览器重试", 400);
    }
    const durationMs = Number(body.duration_ms);
    if (
      !Number.isInteger(durationMs) ||
      durationMs <= 0 ||
      durationMs > 30 * 60 * 1000
    ) {
      return fail("录音时长不正确", 400);
    }

    try {
      if (body.action === "prepare") {
        const sizeBytes = Number(body.size);
        if (
          !Number.isInteger(sizeBytes) ||
          sizeBytes <= 0 ||
          sizeBytes > RECORDING_MAX_SIZE
        ) {
          return fail("录音文件过大或为空（最大 20MB）", 400);
        }
        await getAnswerForAudioUpload({
          userId: user.id,
          sessionId: id,
          answerId,
        });
        const path = `practice/${id}/${answerId}/${Date.now()}-${randomUUID().slice(
          0,
          8,
        )}.${ext}`;
        const target = await createRecordingUploadTarget(path);
        return json({
          upload_url: target.signedUrl,
          token: target.token,
          path: target.path,
          mime,
        });
      }

      if (body.action === "confirm") {
        const path = typeof body.path === "string" ? body.path.trim() : "";
        const expectedPrefix = `practice/${id}/${answerId}/`;
        if (
          !path.startsWith(expectedPrefix) ||
          !/^[A-Za-z0-9._/-]+$/.test(path) ||
          path.includes("..")
        ) {
          return fail("录音路径不正确", 400);
        }
        const sizeBytes = Number(body.size);
        if (
          !Number.isInteger(sizeBytes) ||
          sizeBytes <= 0 ||
          sizeBytes > RECORDING_MAX_SIZE
        ) {
          return fail("录音文件大小不正确", 400);
        }
        const exists = await recordingObjectExists(path);
        if (!exists) {
          throw new PracticeSessionError("录音文件尚未上传完成，请重试", 400);
        }
        const answer = await confirmAnswerAudio({
          userId: user.id,
          sessionId: id,
          answerId,
          path,
          mime,
          durationMs,
          sizeBytes,
        });
        return json({ ok: true, answer });
      }

      return fail("不支持的操作", 400);
    } catch (err) {
      return handlePracticeApiError(err, "practice answer audio");
    }
  },
};

Deno.serve(defineFunction(handlers, "practice"));
