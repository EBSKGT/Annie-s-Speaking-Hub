import "server-only";
import { NextResponse } from "next/server";
import { isDbNotConfiguredError } from "../db";
import { isStorageNotConfiguredError } from "../supabase/storage";
import { SttConfigError, SttRequestError } from "../stt/client";
import { PracticeScoreError } from "./scoring";
import { PracticeSessionError } from "./sessions";

/** 练习相关 API 统一错误响应 */
export function handlePracticeApiError(
  err: unknown,
  tag: string,
): NextResponse {
  if (err instanceof PracticeSessionError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  if (err instanceof PracticeScoreError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  if (err instanceof SttConfigError) {
    return NextResponse.json({ error: err.message }, { status: 503 });
  }
  if (err instanceof SttRequestError) {
    return NextResponse.json({ error: err.message }, { status: 502 });
  }
  if (isStorageNotConfiguredError(err)) {
    return NextResponse.json({ error: err.message }, { status: 503 });
  }
  if (isDbNotConfiguredError(err)) {
    return NextResponse.json({ error: err.message }, { status: 503 });
  }
  console.error(`[${tag}]`, err);
  return NextResponse.json(
    { error: "服务暂时不可用，请稍后再试" },
    { status: 500 },
  );
}
