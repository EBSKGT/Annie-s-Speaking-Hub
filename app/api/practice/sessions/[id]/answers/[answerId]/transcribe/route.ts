import { NextResponse } from "next/server";
import { requireApiRoles } from "@/lib/api-auth";
import { handlePracticeApiError } from "@/lib/practice/api-errors";
import {
  PracticeSessionError,
  getAnswerForTranscription,
  saveAnswerTranscription,
} from "@/lib/practice/sessions";
import { transcribeAudio } from "@/lib/stt/client";
import { downloadRecordingObject } from "@/lib/supabase/storage";

const PRACTICE_ROLES = ["student", "teacher", "admin"] as const;

/** 语音转文字：从 Storage 下载录音 → 服务端调用 STT → 保存口语稿（待学生确认） */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string; answerId: string }> },
) {
  const guard = await requireApiRoles([...PRACTICE_ROLES]);
  if ("response" in guard) return guard.response;
  const { id, answerId } = await params;

  try {
    const audio = await getAnswerForTranscription({
      userId: guard.user.id,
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
    });
    const answer = await saveAnswerTranscription({
      userId: guard.user.id,
      sessionId: id,
      answerId,
      text,
    });
    return NextResponse.json({ ok: true, answer });
  } catch (err) {
    return handlePracticeApiError(err, "practice answer transcribe");
  }
}
