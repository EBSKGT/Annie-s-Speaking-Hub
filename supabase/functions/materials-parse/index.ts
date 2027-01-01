import { defineFunction, json, fail, type Handler } from "../_shared/http.ts";
import { AiConfigError } from "../_shared/ai/config.ts";
import { AiRequestError } from "../_shared/ai/client.ts";
import { AiParseError } from "../_shared/ai/parse-material.ts";
import { isDbNotConfiguredError } from "../_shared/db.ts";
import {
  MaterialParseError,
  parseMaterialForUser,
} from "../_shared/material-parsing.ts";
import { isUuid } from "../_shared/materials.ts";
import { MaterialExtractError } from "../_shared/materials-extract.ts";
import { isStorageNotConfiguredError } from "../_shared/supabase/storage.ts";

const handlers: Record<string, Handler> = {
  parse: async (payload, ctx) => {
    const user = await ctx.authorize(["teacher", "admin"]);
    const id = payload.params.id;
    if (!isUuid(id)) {
      return fail("材料 ID 不正确", 400);
    }

    try {
      const result = await parseMaterialForUser({
        materialId: id,
        actorId: user.id,
      });
      return json({ ok: true, ...result });
    } catch (err) {
      if (err instanceof MaterialParseError) {
        return fail(err.message, err.status);
      }
      if (err instanceof AiConfigError) {
        return fail(err.message, 503);
      }
      if (
        err instanceof MaterialExtractError ||
        err instanceof AiRequestError ||
        err instanceof AiParseError
      ) {
        return fail(err.message, 422);
      }
      if (isStorageNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[materials parse POST]", err);
      return fail("解析失败，请稍后再试", 500);
    }
  },
};

Deno.serve(defineFunction(handlers, "materials-parse"));
