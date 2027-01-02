import { isDbNotConfiguredError, getDb } from "../_shared/db.ts";
import { decodeBase64, defineFunction, fail, json, type Handler } from "../_shared/http.ts";
import { isValidTargetScore } from "../_shared/practice/types.ts";
import {
  AVATAR_MIME_EXT,
  normalizeEmail,
  validateAvatarFile,
  validateDisplayName,
  validateEmail,
  validatePassword,
  validateRealName,
} from "../_shared/profile-rules.ts";
import {
  getProfileEmailBinding,
  getSettingsProfile,
  isValidTheme,
  updateProfileAvatarUrl,
  updateProfileBasicInfo,
  updateProfileEmailByAuthUserId,
  updateProfileTargetScore,
  updateProfileTheme,
} from "../_shared/settings.ts";
import {
  getServerAuthAdminClient,
  getServerAuthClient,
  isAuthConfigError,
  mapAuthError,
} from "../_shared/supabase/auth-server.ts";
import {
  isStorageNotConfiguredError,
  removeAvatarObjectByUrl,
  removeClassBadgeByUrl,
  removeRecordingObject,
  uploadAvatarObject,
} from "../_shared/supabase/storage.ts";

const handlers: Record<string, Handler> = {
  profile_get: async (_payload, ctx) => {
    const user = await ctx.authorize(["student", "teacher", "admin"]);
    const profile = await getSettingsProfile(user.id);
    if (!profile) {
      return fail("账号资料不存在", 404);
    }
    return json({ profile });
  },

  profile_update: async (payload, ctx) => {
    const user = await ctx.authorize(["student", "teacher", "admin"]);
    const body = payload.body;

    const displayNameError = validateDisplayName(body.display_name);
    if (displayNameError) {
      return fail(displayNameError, 400);
    }
    const realNameError = validateRealName(body.real_name);
    if (realNameError) {
      return fail(realNameError, 400);
    }

    try {
      const realName =
        typeof body.real_name === "string" ? body.real_name.trim() : "";
      const profile = await updateProfileBasicInfo({
        userId: user.id,
        displayName: (body.display_name as string).trim(),
        realName: realName || null,
      });
      if (!profile) {
        return fail("账号资料不存在", 404);
      }
      return json({ ok: true, profile });
    } catch (err) {
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[settings profile PATCH]", err);
      return fail("保存基本信息失败，请稍后再试", 500);
    }
  },

  target_score: async (payload, ctx) => {
    const user = await ctx.authorize(["student", "teacher", "admin"]);
    const body = payload.body;

    if (!isValidTargetScore(body.target_score)) {
      return fail("目标分数需为 0–9 之间、步长 0.5 的数值", 400);
    }

    try {
      await updateProfileTargetScore({
        userId: user.id,
        targetScore: body.target_score,
      });
      return json({ ok: true, target_score: body.target_score });
    } catch (err) {
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[settings target-score PATCH]", err);
      return fail("保存目标分数失败，请稍后再试", 500);
    }
  },

  theme: async (payload, ctx) => {
    const user = await ctx.authorize(["student", "teacher", "admin"]);
    const theme = payload.body.theme;
    if (!isValidTheme(theme)) {
      return fail("主题配色不正确", 400);
    }
    try {
      await updateProfileTheme({ userId: user.id, theme });
      return json({ ok: true, theme });
    } catch (err) {
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[settings theme PATCH]", err);
      return fail("保存主题配色失败，请稍后再试", 500);
    }
  },

  /**
   * 账号注销：校验密码 → 清理 Storage 录音/头像/班徽 → 删除 Supabase Auth 用户 → 删除数据库账号及关联数据。
   * 任一步失败都返回明确错误，不静默失败。
   */
  delete_account: async (payload, ctx) => {
    const user = await ctx.authorize(["student", "teacher", "admin"]);
    const body = payload.body;
    const currentPassword = body.current_password;
    if (typeof currentPassword !== "string" || !currentPassword) {
      return fail("请输入当前密码以确认注销", 400);
    }
    if (
      typeof body.confirm_text !== "string" ||
      body.confirm_text.trim() !== "注销账号"
    ) {
      return fail("请输入“注销账号”完成二次确认", 400);
    }

    try {
      const binding = await getProfileEmailBinding(user.id);
      if (!binding?.email || !binding.auth_user_id) {
        return fail(
          "该账号未绑定邮箱认证，无法自助注销，请联系管理员处理",
          409,
          "auth_not_bound",
        );
      }

      // 1. 验证当前密码
      const auth = getServerAuthClient();
      const signIn = await auth.auth.signInWithPassword({
        email: binding.email,
        password: currentPassword,
      });
      if (signIn.error) {
        const info = mapAuthError(signIn.error, "updatePassword");
        return fail(
          info.code === "invalid_credentials" ? "当前密码错误，无法注销账号" : info.message,
          info.status,
          info.code,
        );
      }

      const db = await getDb();

      // 2. 收集并清理当前用户的 Storage 文件
      const audioRows = await db<{ audio_path: string | null }[]>`
        SELECT pa.audio_path
        FROM practice_answers pa
        JOIN practice_sessions ps ON ps.id = pa.session_id
        WHERE ps.student_id = ${user.id} AND pa.audio_path IS NOT NULL
      `;
      const classBadgeRows = await db<{ avatar_url: string | null }[]>`
        SELECT avatar_url FROM classes
        WHERE teacher_id = ${user.id} AND avatar_url IS NOT NULL
      `;
      for (const row of audioRows) {
        await removeRecordingObject(row.audio_path).catch(() => {});
      }
      for (const row of classBadgeRows) {
        await removeClassBadgeByUrl(row.avatar_url).catch(() => {});
      }
      if (binding.avatar_url) {
        await removeAvatarObjectByUrl(binding.avatar_url).catch(() => {});
      }

      // 3. 删除 Supabase Auth 用户（失败则中止，避免数据不一致）
      const admin = getServerAuthAdminClient();
      const deleted = await admin.auth.admin.deleteUser(binding.auth_user_id);
      if (deleted.error) {
        const info = mapAuthError(deleted.error, "signIn");
        return fail(
          `删除认证账号失败：${info.message}`,
          info.status >= 400 ? info.status : 502,
          "auth_delete_failed",
        );
      }

      // 4. 删除数据库账号及关联记录（外键级联清理练习/作答/成员/提交等）
      try {
        await db.begin(async (tx) => {
          await tx`
            DELETE FROM assignments
            WHERE class_id IN (
              SELECT id FROM classes WHERE teacher_id = ${user.id}
            )
          `;
          await tx`DELETE FROM classes WHERE teacher_id = ${user.id}`;
          await tx`
            DELETE FROM practice_sessions
            WHERE student_id = ${user.id}
          `;
          await tx`DELETE FROM users WHERE id = ${user.id}`;
        });
      } catch (cleanupErr) {
        console.error("[settings delete_account cleanup]", cleanupErr);
        return fail(
          "认证账号已删除，但清理账号关联数据失败，请联系管理员处理",
          500,
          "cleanup_failed",
        );
      }

      return json({ ok: true, message: "账号已注销" });
    } catch (err) {
      if (isAuthConfigError(err)) {
        return fail(err.message, 503, "auth_not_configured");
      }
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[settings delete_account POST]", err);
      return fail("账号注销失败，请稍后再试", 500);
    }
  },

  password: async (payload, ctx) => {
    const user = await ctx.authorize(["student", "teacher", "admin"]);
    const body = payload.body;

    const currentPassword = body.current_password;
    if (typeof currentPassword !== "string" || !currentPassword) {
      return fail("请输入当前密码", 400);
    }
    const newPasswordError = validatePassword(body.new_password);
    if (newPasswordError) {
      return fail(newPasswordError, 400);
    }
    const newPassword = body.new_password as string;
    if (newPassword === currentPassword) {
      return fail("新密码不能与当前密码相同", 400);
    }

    try {
      const binding = await getProfileEmailBinding(user.id);
      if (!binding?.email || !binding.auth_user_id) {
        return fail("该账号尚未绑定邮箱认证，无法修改密码，请联系管理员", 409, "auth_not_bound");
      }

      const auth = getServerAuthClient();
      const signIn = await auth.auth.signInWithPassword({
        email: binding.email,
        password: currentPassword,
      });
      if (signIn.error) {
        const info = mapAuthError(signIn.error, "updatePassword");
        return fail(
          info.code === "invalid_credentials" ? "当前密码错误" : info.message,
          info.status,
          info.code,
        );
      }

      const updated = await auth.auth.updateUser({ password: newPassword });
      if (updated.error) {
        const info = mapAuthError(updated.error, "updatePassword");
        return fail(info.message, info.status, info.code);
      }

      return json({ ok: true, message: "密码修改成功" });
    } catch (err) {
      if (isAuthConfigError(err)) {
        return fail(err.message, 503, "auth_not_configured");
      }
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[settings password POST]", err);
      return fail("修改密码失败，请稍后再试", 500);
    }
  },

  email: async (payload, ctx) => {
    const user = await ctx.authorize(["student", "teacher", "admin"]);
    const body = payload.body;

    const newEmail = normalizeEmail(body.email);
    const emailError = validateEmail(newEmail);
    if (emailError) {
      return fail(emailError, 400);
    }
    const currentPassword = body.current_password;
    if (typeof currentPassword !== "string" || !currentPassword) {
      return fail("请输入当前密码", 400);
    }

    try {
      const binding = await getProfileEmailBinding(user.id);
      if (!binding?.email || !binding.auth_user_id) {
        return fail("该账号尚未绑定邮箱认证，请联系管理员处理", 409, "auth_not_bound");
      }
      if (binding.email.toLowerCase() === newEmail) {
        return fail("新邮箱与当前邮箱相同", 400);
      }

      const db = await getDb();
      const taken = await db<{ id: number }[]>`
        SELECT id FROM profiles
        WHERE lower(email) = ${newEmail} AND id <> ${user.id}
        LIMIT 1
      `;
      if (taken[0]) {
        return fail("该邮箱已被其他账号使用", 409, "email_taken");
      }

      const auth = getServerAuthClient();
      const signIn = await auth.auth.signInWithPassword({
        email: binding.email,
        password: currentPassword,
      });
      if (signIn.error) {
        const info = mapAuthError(signIn.error, "updateEmail");
        return fail(
          info.code === "invalid_credentials" ? "当前密码错误" : info.message,
          info.status,
          info.code,
        );
      }

      const siteUrl =
        Deno.env.get("SITE_URL")?.trim() ||
        "https://ebskgt.github.io/Annie-s-Speaking-Hub";
      const updated = await auth.auth.updateUser(
        { email: newEmail },
        { emailRedirectTo: `${siteUrl}/auth/callback/` },
      );
      if (updated.error) {
        const info = mapAuthError(updated.error, "updateEmail");
        return fail(info.message, info.status, info.code);
      }

      const authUser = updated.data.user;
      if (authUser?.email?.toLowerCase() === newEmail && !authUser.new_email) {
        await updateProfileEmailByAuthUserId({
          authUserId: binding.auth_user_id,
          email: newEmail,
        });
        return json({
          ok: true,
          status: "success",
          email: newEmail,
          message: "邮箱修改成功",
        });
      }

      return json({
        ok: true,
        status: "pending",
        email: newEmail,
        message:
          "确认邮件已发送至新邮箱，请点击邮件中的链接完成修改；修改完成前当前邮箱仍然有效。",
      });
    } catch (err) {
      if (isAuthConfigError(err)) {
        return fail(err.message, 503, "auth_not_configured");
      }
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[settings email POST]", err);
      return fail("修改邮箱失败，请稍后再试", 500);
    }
  },

  avatar: async (payload, ctx) => {
    const user = await ctx.authorize(["student", "teacher", "admin"]);
    const body = payload.body;

    const fileBase64 =
      typeof body.file_base64 === "string" ? body.file_base64 : "";
    if (!fileBase64) {
      return fail("请选择要上传的头像图片", 400);
    }
    let bytes: Uint8Array;
    try {
      bytes = decodeBase64(fileBase64);
    } catch {
      return fail("请求格式不正确", 400);
    }
    const fileType = typeof body.file_type === "string" ? body.file_type : "";
    const fileError = validateAvatarFile({ type: fileType, size: bytes.length });
    if (fileError) {
      return fail(fileError, 400);
    }

    try {
      const existing = await getProfileEmailBinding(user.id);
      const ext = AVATAR_MIME_EXT[fileType];
      const path = `${user.id}/${crypto.randomUUID()}.${ext}`;
      const avatarUrl = await uploadAvatarObject({
        path,
        data: bytes,
        contentType: fileType,
      });
      await updateProfileAvatarUrl({ userId: user.id, avatarUrl });
      if (existing?.avatar_url) {
        await removeAvatarObjectByUrl(existing.avatar_url).catch(() => {});
      }
      return json({ ok: true, avatar_url: avatarUrl });
    } catch (err) {
      if (isStorageNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[settings avatar POST]", err);
      return fail("上传头像失败，请稍后再试", 500);
    }
  },
};

Deno.serve(defineFunction(handlers, "account"));
