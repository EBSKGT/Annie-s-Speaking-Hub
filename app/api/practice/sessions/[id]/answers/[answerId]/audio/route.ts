import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requireApiRoles } from "@/lib/api-auth";
import { handlePracticeApiError } from "@/lib/practice/api-errors";
import {
  PracticeSessionError,
  confirmAnswerAudio,
  getAnswerForAudioUpload,
} from "@/lib/practice/sessions";
import {
  RECORDING_MAX_SIZE,
  createRecordingUploadTarget,
  recordingObjectExists,
} from "@/lib/supabase/storage";

const PRACTICE_ROLES = ["student", "teacher", "admin"] as const;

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

/**
 * 录音上传两步流程（避免经过应用服务器的大文件请求）：
 * 1. action=prepare：校验权限与参数，返回 Supabase Storage 签名上传地址
 * 2. 浏览器直接 PUT 到签名地址
 * 3. action=confirm：校验对象已存在后写入 practice_answers
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; answerId: string }> },
) {
  const guard = await requireApiRoles([...PRACTICE_ROLES]);
  if ("response" in guard) return guard.response;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "请求格式不正确" }, { status: 400 });
  }
  const { id, answerId } = await params;
  const mime = normalizeMime(body.mime);
  const ext = AUDIO_MIME_EXT[mime];
  if (!ext) {
    return NextResponse.json(
      { error: "录音格式不支持，请使用支持录音的浏览器重试" },
      { status: 400 },
    );
  }
  const durationMs = Number(body.duration_ms);
  if (
    !Number.isInteger(durationMs) ||
    durationMs <= 0 ||
    durationMs > 30 * 60 * 1000
  ) {
    return NextResponse.json({ error: "录音时长不正确" }, { status: 400 });
  }

  try {
    if (body.action === "prepare") {
      const sizeBytes = Number(body.size);
      if (
        !Number.isInteger(sizeBytes) ||
        sizeBytes <= 0 ||
        sizeBytes > RECORDING_MAX_SIZE
      ) {
        return NextResponse.json(
          { error: "录音文件过大或为空（最大 20MB）" },
          { status: 400 },
        );
      }
      await getAnswerForAudioUpload({
        userId: guard.user.id,
        sessionId: id,
        answerId,
      });
      const path = `practice/${id}/${answerId}/${Date.now()}-${randomUUID().slice(
        0,
        8,
      )}.${ext}`;
      const target = await createRecordingUploadTarget(path);
      return NextResponse.json({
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
        return NextResponse.json({ error: "录音路径不正确" }, { status: 400 });
      }
      const sizeBytes = Number(body.size);
      if (
        !Number.isInteger(sizeBytes) ||
        sizeBytes <= 0 ||
        sizeBytes > RECORDING_MAX_SIZE
      ) {
        return NextResponse.json({ error: "录音文件大小不正确" }, { status: 400 });
      }
      const exists = await recordingObjectExists(path);
      if (!exists) {
        throw new PracticeSessionError("录音文件尚未上传完成，请重试", 400);
      }
      const answer = await confirmAnswerAudio({
        userId: guard.user.id,
        sessionId: id,
        answerId,
        path,
        mime,
        durationMs,
        sizeBytes,
      });
      return NextResponse.json({ ok: true, answer });
    }

    return NextResponse.json({ error: "不支持的操作" }, { status: 400 });
  } catch (err) {
    return handlePracticeApiError(err, "practice answer audio");
  }
}
