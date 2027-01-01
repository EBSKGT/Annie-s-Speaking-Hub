import { defineFunction, json, fail, type Handler } from "../_shared/http.ts";
import { isDbNotConfiguredError } from "../_shared/db.ts";
import {
  MaterialPublishError,
  publishMaterialDraft,
} from "../_shared/material-publish.ts";
import { isUuid } from "../_shared/materials.ts";

const handlers: Record<string, Handler> = {
  publish: async (payload, ctx) => {
    const user = await ctx.authorize(["teacher", "admin"]);
    const id = payload.params.id;
    if (!isUuid(id)) {
      return fail("材料 ID 不正确", 400);
    }

    const body = payload.body;
    if (body.draft === undefined || body.draft === null) {
      return fail("缺少发布内容", 400);
    }

    try {
      const summary = await publishMaterialDraft({
        materialId: id,
        draftInput: body.draft,
        actorId: user.id,
      });
      return json({ ok: true, ...summary });
    } catch (err) {
      if (err instanceof MaterialPublishError) {
        return fail(err.message, err.status);
      }
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[materials publish POST]", err);
      return fail("发布失败，请稍后再试", 500);
    }
  },
};

Deno.serve(defineFunction(handlers, "materials-publish"));
