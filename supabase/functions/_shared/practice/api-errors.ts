import { json } from "../http.ts";
import { isDbNotConfiguredError } from "../db.ts";
import { isStorageNotConfiguredError } from "../supabase/storage.ts";
import { SttConfigError, SttRequestError } from "../stt/client.ts";
import { PracticeScoreError } from "./scoring.ts";
import { PracticeSessionError } from "./sessions.ts";

/** 练习相关接口统一错误响应 */
export function handlePracticeApiError(err: unknown, tag: string): Response {
  if (err instanceof PracticeSessionError) {
    return json({ error: err.message }, err.status);
  }
  if (err instanceof PracticeScoreError) {
    return json({ error: err.message }, err.status);
  }
  if (err instanceof SttConfigError) {
    return json({ error: err.message }, 503);
  }
  if (err instanceof SttRequestError) {
    return json({ error: err.message }, 502);
  }
  if (isStorageNotConfiguredError(err)) {
    return json({ error: err.message }, 503);
  }
  if (isDbNotConfiguredError(err)) {
    return json({ error: err.message }, 503);
  }
  console.error(`[${tag}]`, err);
  return json({ error: "服务暂时不可用，请稍后再试" }, 500);
}
