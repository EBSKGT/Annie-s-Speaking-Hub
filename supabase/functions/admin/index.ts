import { randomBytes } from "node:crypto";
import { defineFunction, json, fail, type Handler } from "../_shared/http.ts";
import {
  listAdminUsers,
  listTeacherInviteCodes,
} from "../_shared/admin-data.ts";
import { getDb } from "../_shared/db.ts";

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function generateInviteCode(length = 8): string {
  const bytes = randomBytes(length);
  let code = "";
  for (let i = 0; i < length; i += 1) {
    code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return code;
}

const handlers: Record<string, Handler> = {
  users_list: async (_payload, ctx) => {
    await ctx.authorize(["admin"]);
    try {
      const users = await listAdminUsers();
      return json({ users });
    } catch (err) {
      console.error("[admin/users]", err);
      return fail("服务器出错了，请稍后再试", 500);
    }
  },

  user_approve: async (payload, ctx) => {
    await ctx.authorize(["admin"]);
    const userId = Number(payload.params.id);
    if (!Number.isInteger(userId) || userId <= 0) {
      return fail("用户 ID 不正确", 400);
    }
    try {
      const db = await getDb();
      const rows = await db<{ id: number }[]>`
        UPDATE profiles
        SET is_approved = true, updated_at = now()
        WHERE id = ${userId}
        RETURNING id
      `;
      if (rows.length === 0) {
        return fail("用户不存在", 404);
      }
      return json({ ok: true });
    } catch (err) {
      console.error("[admin/approve]", err);
      return fail("服务器出错了，请稍后再试", 500);
    }
  },

  invite_codes_list: async (_payload, ctx) => {
    await ctx.authorize(["admin"]);
    try {
      const inviteCodes = await listTeacherInviteCodes();
      return json({ inviteCodes });
    } catch (err) {
      console.error("[admin/invite-codes GET]", err);
      return fail("服务器出错了，请稍后再试", 500);
    }
  },

  invite_code_create: async (payload, ctx) => {
    const user = await ctx.authorize(["admin"]);
    const body = payload.body;

    const maxUses = body.maxUses === undefined ? 1 : Number(body.maxUses);
    const expiresInDays =
      body.expiresInDays === undefined ? 7 : Number(body.expiresInDays);

    if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 100) {
      return fail("可使用次数需为 1–100 的整数", 400);
    }
    if (
      !Number.isInteger(expiresInDays) ||
      expiresInDays < 1 ||
      expiresInDays > 365
    ) {
      return fail("有效天数需为 1–365 的整数", 400);
    }

    try {
      const db = await getDb();
      const code = generateInviteCode();
      const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);
      const rows = await db<
        {
          id: string;
          code: string;
          max_uses: number;
          used_count: number;
          expires_at: Date;
          is_active: boolean;
          created_at: Date;
        }[]
      >`
        INSERT INTO teacher_invite_codes (code, created_by, expires_at, max_uses)
        VALUES (${code}, ${user.id}, ${expiresAt}, ${maxUses})
        RETURNING id, code, max_uses, used_count, expires_at, is_active, created_at
      `;
      const row = rows[0];
      return json(
        {
          inviteCode: {
            ...row,
            expires_at: row.expires_at.toISOString(),
            created_at: row.created_at.toISOString(),
            used_by: [],
          },
        },
        201,
      );
    } catch (err) {
      console.error("[admin/invite-codes POST]", err);
      return fail("服务器出错了，请稍后再试", 500);
    }
  },
};

Deno.serve(defineFunction(handlers, "admin"));
