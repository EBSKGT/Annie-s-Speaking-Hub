import { defineFunction, json, type Handler } from "../_shared/http.ts";
import { handlePracticeApiError } from "../_shared/practice/api-errors.ts";
import {
  PracticeSessionError,
  getAnswerForTranscription,
  saveAnswerTranscription,
} from "../_shared/practice/sessions.ts";
import { transcribeAudio } from "../_shared/stt/client.ts";
import { downloadRecordingObject } from "../_shared/supabase/storage.ts";

const handlers: Record<string, Handler> = {
  /** 语音转文字：从 Storage 下载录音 → 服务端调用 STT → 保存口语稿（待学生确认） */
  transcribe: async (payload, ctx) => {
    const user = await ctx.authorize(["student", "teacher", "admin"]);
    const { id, answerId } = payload.params;

    try {
      const audio = await getAnswerForTranscription({
        userId: user.id,
        sessionId: id,
        answerId,
      });

      let downloaded: { arrayBuffer: ArrayBuffer; contentType: string };
      try {
        downloaded = await downloadRecordingObject(audio.audioPath);
      } catch (err) {
        throw new PracticeSessionError(
          `读取录音文件失败，请重新录音后再试${
            err instanceof Error ? `（${err.message}）` : ""
          }`,
          502,
        );
      }

      const mime = audio.audioMime || downloaded.contentType || "audio/webm";
      const text = await transcribeAudio({
        data: downloaded.arrayBuffer,
        mime,
        userId: user.id,
      });
      const answer = await saveAnswerTranscription({
        userId: user.id,
        sessionId: id,
        answerId,
        text,
      });
      return json({ ok: true, answer });
    } catch (err) {
      return handlePracticeApiError(err, "practice answer transcribe");
    }
  },
};

Deno.serve(defineFunction(handlers, "practice-transcribe"));
