import { getAuthUser, type Role } from "../_shared/auth.ts";
import { getDb, isDbNotConfiguredError } from "../_shared/db.ts";
import { defineFunction, fail, json, type Handler } from "../_shared/http.ts";
import { normalizeEmail, validateDisplayName, validateEmail, validatePassword } from "../_shared/profile-rules.ts";
import {
  RegistrationError,
  stripPendingRegistrationFields,
  updatePendingInviteCode,
  validateInviteCodeRow,
  type InviteCodeRow,
} from "../_shared/registration.ts";
import { updateProfileEmailByAuthUserId } from "../_shared/settings.ts";
import {
  getServerAuthAdminClient,
  getServerAuthClient,
  isAuthConfigError,
  mapAuthError,
} from "../_shared/supabase/auth-server.ts";

type LoginProfileRow = {
  id: number;
  username: string;
  display_name: string;
  real_name: string | null;
  role: Role;
  is_approved: boolean;
  is_active: boolean;
  email: string | null;
  auth_user_id: string | null;
  extra: unknown;
};

type ExistingProfileRow = {
  id: number;
  role: Role;
  display_name: string;
  email: string | null;
  extra: unknown;
};

type LockedProfileRow = {
  id: number;
  role: Role;
  extra: unknown;
};

type CompletedProfileRow = {
  id: number;
  username: string;
  display_name: string;
  real_name: string | null;
  role: Role;
  email: string | null;
};

function registrationStatusOf(extra: unknown): string | null {
  if (!extra || typeof extra !== "object" || Array.isArray(extra)) return null;
  const value = (extra as Record<string, unknown>).registration_status;
  return typeof value === "string" ? value : null;
}

const handlers: Record<string, Handler> = {
  login: async (payload) => {
    const body = payload.body;
    const rawAccount =
      typeof body.account === "string"
        ? body.account.trim()
        : typeof body.email === "string"
          ? body.email.trim()
          : "";
    if (!rawAccount) {
      return fail("请填写邮箱或昵称", 400);
    }
    if (rawAccount.length > 254) {
      return fail("账号长度不正确", 400);
    }
    const isEmailLogin = rawAccount.includes("@");
    if (isEmailLogin) {
      const emailError = validateEmail(rawAccount);
      if (emailError) {
        return fail(emailError, 400);
      }
    }
    const password = body.password;
    if (typeof password !== "string" || !password) {
      return fail("请填写密码", 400);
    }

    try {
      const db = await getDb();
      let profile: LoginProfileRow | undefined;
      if (isEmailLogin) {
        const email = normalizeEmail(rawAccount);
        const rows = await db<LoginProfileRow[]>`
          SELECT p.id, u.username, p.display_name, p.real_name, p.role,
                 p.is_approved, p.is_active, p.email, p.auth_user_id, p.extra
          FROM profiles p
          JOIN users u ON u.id = p.id
          WHERE lower(p.email) = ${email}
          LIMIT 1
        `;
        profile = rows[0];
        if (!profile) {
          // 检查是否为尚未完成邮箱验证或未绑定资料的 Supabase Auth 用户
          try {
            const authProbe = getServerAuthClient();
            const probe = await authProbe.auth.signInWithPassword({
              email,
              password: password as string,
            });
            if (probe.error) {
              const info = mapAuthError(probe.error, "signIn");
              if (info.code === "email_not_confirmed") {
                return fail(
                  "邮箱尚未验证，请切换到注册页重新发送验证码并完成邮箱验证",
                  403,
                  "email_not_confirmed",
                );
              }
              return fail("账号不存在，请先注册", 404, "account_not_found");
            }
            if (probe.data.user?.email_confirmed_at) {
              return fail(
                "该邮箱已在认证系统中存在但未绑定账号资料，请联系管理员处理",
                409,
                "auth_orphan",
              );
            }
          } catch {
            // 认证探测失败时保持原提示
          }
          return fail("账号不存在，请先注册", 404, "account_not_found");
        }
      } else {
        // 昵称登录：忽略首尾空格与大小写；重名时要求改用邮箱，避免串号
        const rows = await db<LoginProfileRow[]>`
          SELECT p.id, u.username, p.display_name, p.real_name, p.role,
                 p.is_approved, p.is_active, p.email, p.auth_user_id, p.extra
          FROM profiles p
          JOIN users u ON u.id = p.id
          WHERE lower(btrim(p.display_name)) = lower(btrim(${rawAccount}))
          LIMIT 3
        `;
        if (rows.length === 0) {
          return fail("账号不存在，请检查昵称或改用邮箱登录", 404, "account_not_found");
        }
        if (rows.length > 1) {
          return fail("该昵称对应多个账号，请使用邮箱登录", 409, "nickname_ambiguous");
        }
        profile = rows[0];
      }
      if (!profile.auth_user_id || !profile.email) {
        return fail("该账号尚未完成邮箱认证绑定，请联系管理员处理", 409, "auth_not_bound");
      }

      const auth = getServerAuthClient();
      const { data, error } = await auth.auth.signInWithPassword({
        email: profile.email,
        password,
      });
      if (error) {
        const info = mapAuthError(error, "signIn");
        const message =
          info.code === "invalid_credentials"
            ? "密码错误，请重新输入"
            : info.message;
        return fail(message, info.status, info.code);
      }
      const authUser = data.user;
      if (!authUser || authUser.id !== profile.auth_user_id) {
        return fail("认证账号与本地账号不匹配，请联系管理员", 409, "auth_mismatch");
      }

      const extra =
        profile.extra && typeof profile.extra === "object"
          ? (profile.extra as Record<string, unknown>)
          : {};
      if (extra.registration_status === "pending_profile" || !profile.display_name) {
        return json({
          ok: true,
          registrationIncomplete: true,
          next: "/register/complete/",
          email: profile.email,
          session: {
            access_token: data.session?.access_token,
            refresh_token: data.session?.refresh_token,
          },
          user: {
            id: profile.id,
            username: profile.username,
            display_name: profile.display_name,
            role: profile.role,
          },
        });
      }

      if (!profile.is_active) {
        return fail("账号已被停用，请联系管理员", 403, "account_disabled");
      }
      if (!profile.is_approved) {
        return fail(
          profile.role === "teacher"
            ? "教师账号待管理员审批，请等待管理员通过后再登录"
            : "账号待管理员审批",
          403,
          "pending_approval",
        );
      }

      return json({
        ok: true,
        user: {
          id: profile.id,
          username: profile.username,
          display_name: profile.display_name,
          real_name: profile.real_name,
          role: profile.role,
          is_approved: profile.is_approved,
          is_active: profile.is_active,
          email: profile.email,
        },
        session: {
          access_token: data.session?.access_token,
          refresh_token: data.session?.refresh_token,
        },
      });
    } catch (err) {
      if (isAuthConfigError(err)) {
        return fail(err.message, 503, "auth_not_configured");
      }
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[login]", err);
      return fail("登录失败，请稍后再试", 500);
    }
  },

  logout: () => json({ ok: true }),

  me: async (_payload, ctx) => {
    try {
      const user = await getAuthUser(ctx.req);
      if (!user) {
        return fail("未登录", 401);
      }
      return json({
        user: {
          id: user.id,
          username: user.username,
          display_name: user.display_name,
          role: user.role,
          is_approved: user.is_approved,
          is_active: user.is_active,
          class_id: user.class_id,
          email: user.email,
          avatar_url: user.avatar_url,
          target_score: user.target_score,
          theme: user.theme,
          registration_status: registrationStatusOf(user.extra),
        },
      });
    } catch (err) {
      if (isAuthConfigError(err)) {
        return fail(err.message, 503, "auth_not_configured");
      }
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[me]", err);
      return fail("服务器出错了，请稍后再试", 500);
    }
  },

  register_start: async (payload) => {
    const body = payload.body;
    const email = normalizeEmail(body.email);
    const emailError = validateEmail(email);
    if (emailError) {
      return fail(emailError, 400);
    }
    const password = body.password;
    const passwordError = validatePassword(password);
    if (passwordError) {
      return fail(passwordError, 400);
    }
    const roleInput = body.role;
    const role =
      roleInput === undefined ||
      roleInput === null ||
      roleInput === "" ||
      roleInput === "student"
        ? "student"
        : roleInput === "teacher"
          ? "teacher"
          : null;
    if (!role) {
      return fail("身份只能是学生或老师", 400);
    }
    const inviteCode =
      typeof body.inviteCode === "string" ? body.inviteCode.trim() : "";
    if (role === "teacher" && !inviteCode) {
      return fail("教师注册需要填写邀请码", 400);
    }

    try {
      const db = await getDb();

      const existingProfile = await db<
        { id: number; extra: unknown }[]
      >`
        SELECT id, extra FROM profiles
        WHERE lower(email) = ${email}
        LIMIT 1
      `;
      if (existingProfile[0]) {
        if (registrationStatusOf(existingProfile[0].extra) === "pending_profile") {
          return fail(
            "该邮箱已通过验证码验证但尚未设置昵称，请直接登录继续完成注册",
            409,
            "registration_pending",
          );
        }
        return fail("该邮箱已注册，请直接登录", 409, "email_registered");
      }

      if (role === "teacher") {
        const rows = await db<InviteCodeRow[]>`
          SELECT id, code, max_uses, used_count, expires_at, is_active
          FROM teacher_invite_codes
          WHERE UPPER(code) = UPPER(${inviteCode})
          LIMIT 1
        `;
        const inviteError = validateInviteCodeRow(rows[0]);
        if (inviteError) {
          return fail(inviteError, 400, "invite_invalid");
        }
      }

      const auth = getServerAuthClient();
      const { data, error } = await auth.auth.signUp({
        email,
        password: password as string,
        options: {
          data: {
            pending_role: role,
            pending_invite_code:
              role === "teacher" ? inviteCode.toUpperCase() : null,
          },
        },
      });

      if (error) {
        const info = mapAuthError(error, "signUp");
        return fail(info.message, info.status, info.code);
      }
      if (!data.user) {
        return fail("发送验证码失败：认证服务未返回用户信息，请稍后重试", 502);
      }

      // 以真实 Auth 用户 id 为准，避免 Supabase 对已存在邮箱返回占位用户时拿不到真实 id
      let authUserId = data.user.id;
      let resolvedAuthUser = false;
      try {
        const authUserRows = await db<{ id: string }[]>`
          SELECT id FROM auth.users WHERE lower(email) = ${email} LIMIT 1
        `;
        if (authUserRows[0]?.id) {
          authUserId = authUserRows[0].id;
          resolvedAuthUser = true;
        }
      } catch (lookupErr) {
        console.warn("[register start] lookup auth.users failed", lookupErr);
      }

      const adminAuth = getServerAuthAdminClient();
      if (!resolvedAuthUser) {
        try {
          for (let page = 1; page <= 10; page += 1) {
            const listed = await adminAuth.auth.admin.listUsers({
              page,
              perPage: 200,
            });
            if (listed.error || !listed.data?.users?.length) break;
            const found = listed.data.users.find(
              (item) => (item.email ?? "").toLowerCase() === email,
            );
            if (found) {
              authUserId = found.id;
              break;
            }
            if (listed.data.users.length < 200) break;
          }
        } catch (listErr) {
          console.warn("[register start] listUsers failed", listErr);
        }
      }

      // 强制写入本次注册的身份意图，防止旧账号残留的 pending_role=student 覆盖教师邀请码注册
      const { error: metadataError } = await adminAuth.auth.admin.updateUserById(
        authUserId,
        {
          user_metadata: {
            pending_role: role,
            pending_invite_code:
              role === "teacher" ? inviteCode.toUpperCase() : null,
          },
        },
      );
      if (metadataError) {
        console.error("[register start] update metadata failed", metadataError);
        return fail(
          `保存注册身份信息失败：${metadataError.message || "请稍后重试"}`,
          502,
          "metadata_update_failed",
        );
      }

      // Supabase 对已存在的邮箱可能返回 identities 为空的占位用户，此时直接再次发送验证码
      const identities = (
        data.user as { identities?: unknown[] | null }
      ).identities;
      if (Array.isArray(identities) && identities.length === 0) {
        const { error: resendError } = await auth.auth.resend({
          type: "signup",
          email,
        });
        if (resendError) {
          const info = mapAuthError(resendError, "resend");
          if (info.code === "user_already_exists") {
            return fail(
              "该邮箱已在认证系统中存在但未绑定注册资料，请联系管理员处理",
              409,
              "auth_orphan",
            );
          }
          return fail(
            `该邮箱此前已提交过注册，重新发送验证码失败：${info.message}`,
            info.status,
            info.code,
          );
        }
        return json({
          ok: true,
          requiresVerification: true,
          email,
          role,
          resent: true,
        });
      }
      // 若 Supabase 未开启邮箱验证（Confirm email），signUp 会直接返回已确认会话，验证码流程无法进行
      if (data.session && data.user.email_confirmed_at) {
        return fail(
          "Supabase Auth 尚未开启邮箱验证（Confirm email），无法发送验证码，请联系管理员检查配置",
          503,
          "email_confirm_disabled",
        );
      }

      return json({
        ok: true,
        requiresVerification: true,
        email,
        role,
      });
    } catch (err) {
      if (isAuthConfigError(err)) {
        return fail(err.message, 503, "auth_not_configured");
      }
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[register start]", err);
      return fail("发送验证码失败，请稍后重试", 500);
    }
  },

  register_verify_otp: async (payload) => {
    const body = payload.body;
    const email = normalizeEmail(body.email);
    const emailError = validateEmail(email);
    if (emailError) {
      return fail(emailError, 400);
    }
    const token = typeof body.token === "string" ? body.token.trim() : "";
    if (!/^\d{6,10}$/.test(token)) {
      return fail("请输入 6–10 位数字邮箱验证码（以邮件实际收到的位数为准）", 400);
    }

    try {
      const auth = getServerAuthClient();
      const { data, error } = await auth.auth.verifyOtp({
        email,
        token,
        type: "signup",
      });
      if (error) {
        const info = mapAuthError(error, "verifyOtp");
        return fail(info.message, info.status, info.code);
      }
      const authUser = data.user;
      if (!authUser?.id) {
        return fail("验证码验证失败，请重新获取验证码", 400);
      }
      if (!data.session) {
        // 极少数情况下 verifyOtp 已确认邮箱但未返回会话，后续可让用户用密码登录继续完善资料
        console.warn("[register verify-otp] session missing after successful verifyOtp");
      }

      // 以 Admin 查询到的最新用户信息为准，确保读取到 register_start 刚写入的身份意图
      let latestAuthUser = authUser;
      try {
        const adminAuth = getServerAuthAdminClient();
        const latest = await adminAuth.auth.admin.getUserById(authUser.id);
        if (!latest.error && latest.data.user) {
          latestAuthUser = latest.data.user;
        }
      } catch (fetchUserErr) {
        console.warn("[register verify-otp] refresh auth user failed", fetchUserErr);
      }
      const metadata = latestAuthUser.user_metadata ?? {};
      const role: Role =
        metadata.pending_role === "teacher" ? "teacher" : "student";
      const pendingInviteCode =
        role === "teacher" &&
        typeof metadata.pending_invite_code === "string" &&
        metadata.pending_invite_code.trim()
          ? metadata.pending_invite_code.trim().toUpperCase()
          : null;
      if (role === "teacher" && !pendingInviteCode) {
        return fail(
          "教师注册缺少有效的邀请码信息，请重新选择教师注册并填写邀请码",
          400,
          "invite_missing",
        );
      }

      const db = await getDb();
      if (role === "teacher" && pendingInviteCode) {
        const codeRows = await db<InviteCodeRow[]>`
          SELECT id, code, max_uses, used_count, expires_at, is_active
          FROM teacher_invite_codes
          WHERE UPPER(code) = UPPER(${pendingInviteCode})
          LIMIT 1
        `;
        const inviteError = validateInviteCodeRow(codeRows[0]);
        if (inviteError) {
          return fail(inviteError, 400, "invite_invalid");
        }
      }

      const existingRows = await db<ExistingProfileRow[]>`
        SELECT id, role, display_name, email, extra
        FROM profiles
        WHERE auth_user_id = ${authUser.id}
        LIMIT 1
      `;
      const existing = existingRows[0];

      if (existing) {
        const extra =
          existing.extra && typeof existing.extra === "object"
            ? (existing.extra as Record<string, unknown>)
            : {};
        if (extra.registration_status !== "pending_profile") {
          return fail("该邮箱已完成注册，请直接登录", 409, "already_registered");
        }
        await db`
          UPDATE profiles
          SET email = ${email},
              role = ${role},
              target_score = CASE WHEN ${role} = 'student' THEN COALESCE(target_score, 6.5) ELSE target_score END,
              updated_at = now()
          WHERE id = ${existing.id}
        `;
        if (pendingInviteCode) {
          await updatePendingInviteCode(existing.id, pendingInviteCode);
        } else if (role === "student") {
          await db`
            UPDATE profiles
            SET extra = COALESCE(extra, '{}'::jsonb) - 'pending_invite_code',
                updated_at = now()
            WHERE id = ${existing.id}
          `;
        }
      } else {
        const emailTaken = await db<{ id: number }[]>`
          SELECT id FROM profiles WHERE lower(email) = ${email} LIMIT 1
        `;
        if (emailTaken[0]) {
          return fail("该邮箱已被其他账号使用，请联系管理员处理", 409, "email_taken");
        }

        await db.begin(async (tx) => {
          let username = email;
          const takenUsername = await tx<{ id: number }[]>`
            SELECT id FROM users WHERE username = ${username} LIMIT 1
          `;
          if (takenUsername[0]) {
            username = `${email.split("@")[0]}_${authUser.id.slice(0, 8)}`;
          }
          const takenAgain = await tx<{ id: number }[]>`
            SELECT id FROM users WHERE username = ${username} LIMIT 1
          `;
          if (takenAgain[0]) {
            username = `u_${authUser.id.replace(/-/g, "").slice(0, 16)}`;
          }

          const insertedUsers = await tx<{ id: number }[]>`
            INSERT INTO users (username, password_hash)
            VALUES (${username}, '!supabase-auth')
            RETURNING id
          `;
          const userId = insertedUsers[0].id;

          const extra: Record<string, unknown> = {
            registration_status: "pending_profile",
          };
          if (role === "teacher" && pendingInviteCode) {
            extra.pending_invite_code = pendingInviteCode;
          }

          await tx`
            INSERT INTO profiles (
              id, display_name, role, is_approved, is_active, email,
              auth_user_id, target_score, extra
            )
            VALUES (
              ${userId}, '', ${role}, false, true, ${email},
              ${authUser.id}, ${role === "student" ? 6.5 : null},
              ${tx.json(extra)}
            )
          `;
          return userId;
        });
      }

      return json({
        ok: true,
        next: "profile",
        email,
        role,
        session: data.session
          ? {
              access_token: data.session.access_token,
              refresh_token: data.session.refresh_token,
            }
          : null,
      });
    } catch (err) {
      if (isAuthConfigError(err)) {
        return fail(err.message, 503, "auth_not_configured");
      }
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[register verify-otp]", err);
      return fail("验证码验证失败，请稍后重试", 500);
    }
  },

  register_resend: async (payload) => {
    const body = payload.body;
    const email = normalizeEmail(body.email);
    const emailError = validateEmail(email);
    if (emailError) {
      return fail(emailError, 400);
    }

    try {
      const auth = getServerAuthClient();
      const { error } = await auth.auth.resend({
        type: "signup",
        email,
      });
      if (error) {
        const info = mapAuthError(error, "resend");
        return fail(info.message, info.status, info.code);
      }
      return json({
        ok: true,
        message: "验证码已重新发送，请查收邮箱（含垃圾箱）",
      });
    } catch (err) {
      if (isAuthConfigError(err)) {
        return fail(err.message, 503, "auth_not_configured");
      }
      console.error("[register resend]", err);
      return fail("重新发送验证码失败，请稍后重试", 500);
    }
  },

  register_complete: async (payload, ctx) => {
    const body = payload.body;
    const displayNameError = validateDisplayName(body.display_name);
    if (displayNameError) {
      return fail(displayNameError, 400);
    }
    const displayName = (body.display_name as string).trim();

    try {
      const authUser = await getAuthUser(ctx.req);
      if (!authUser) {
        return fail("注册验证已失效，请重新完成邮箱验证码验证", 401, "reg_expired");
      }

      const db = await getDb();
      const completed = await db.begin(async (tx) => {
        const lockedRows = await tx<LockedProfileRow[]>`
          SELECT id, role, extra FROM profiles WHERE id = ${authUser.id} FOR UPDATE
        `;
        const locked = lockedRows[0];
        if (!locked) {
          throw new RegistrationError("注册资料不存在，请重新注册", 404);
        }
        const extra =
          locked.extra && typeof locked.extra === "object"
            ? (locked.extra as Record<string, unknown>)
            : {};
        if (extra.registration_status !== "pending_profile") {
          throw new RegistrationError("注册资料已完成，请直接登录", 409);
        }

        if (locked.role === "teacher") {
          const rawCode =
            typeof extra.pending_invite_code === "string"
              ? extra.pending_invite_code.trim()
              : "";
          if (!rawCode) {
            throw new RegistrationError(
              "教师注册缺少有效的邀请码，请重新注册并填写邀请码",
              400,
            );
          }
          const codeRows = await tx<InviteCodeRow[]>`
            SELECT id, code, max_uses, used_count, expires_at, is_active
            FROM teacher_invite_codes
            WHERE UPPER(code) = UPPER(${rawCode})
            FOR UPDATE
          `;
          const inviteError = validateInviteCodeRow(codeRows[0]);
          if (inviteError) {
            throw new RegistrationError(inviteError, 400);
          }
          const invite = codeRows[0];
          await tx`
            UPDATE teacher_invite_codes
            SET used_count = used_count + 1
            WHERE id = ${invite.id}
          `;
          await tx`
            INSERT INTO teacher_invite_code_uses (code_id, code, user_id)
            VALUES (${invite.id}, ${invite.code}, ${locked.id})
            ON CONFLICT (user_id) DO NOTHING
          `;
        }

        const cleanExtra = stripPendingRegistrationFields(extra);
        const updatedRows = await tx<CompletedProfileRow[]>`
          UPDATE profiles p
          SET display_name = ${displayName},
              real_name = NULL,
              is_approved = ${locked.role === "student"},
              extra = ${tx.json(cleanExtra)},
              updated_at = now()
          FROM users u
          WHERE p.id = ${locked.id} AND u.id = p.id
          RETURNING p.id, u.username, p.display_name, p.real_name, p.role, p.email
        `;
        const updated = updatedRows[0];
        if (!updated) {
          throw new RegistrationError("保存注册资料失败，请稍后重试", 500);
        }
        return updated;
      });

      if (completed.role === "teacher") {
        return json({
          ok: true,
          pendingApproval: true,
          message:
            "注册完成！教师账号需要管理员审批，通过后请使用邮箱和密码登录。",
        });
      }

      return json({
        ok: true,
        pendingApproval: false,
        user: {
          id: completed.id,
          username: completed.username,
          display_name: completed.display_name,
          real_name: completed.real_name,
          role: completed.role,
          is_approved: true,
        },
      });
    } catch (err) {
      if (err instanceof RegistrationError) {
        return fail(err.message, err.status, err.code);
      }
      if (isAuthConfigError(err)) {
        return fail(err.message, 503, "auth_not_configured");
      }
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[register complete]", err);
      return fail("保存注册资料失败，请稍后重试", 500);
    }
  },

  callback: async (payload) => {
    const body = payload.body;
    const accessToken =
      typeof body.access_token === "string" ? body.access_token : "";
    const refreshToken =
      typeof body.refresh_token === "string" ? body.refresh_token : "";
    if (!accessToken || !refreshToken) {
      return fail("确认链接无效或已过期，请返回个人设置重新发送确认邮件", 400);
    }

    try {
      const auth = getServerAuthClient();
      const sessionResult = await auth.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });
      if (sessionResult.error) {
        const info = mapAuthError(sessionResult.error, "callback");
        return fail(info.message, info.status, info.code);
      }
      let user = sessionResult.data.user;
      if (!user) {
        const userResult = await auth.auth.getUser();
        user = userResult.data.user ?? null;
      }
      if (!user?.id || !user.email) {
        return fail("无法读取确认后的账号邮箱，请返回个人设置重试", 400);
      }
      const email = normalizeEmail(user.email);
      const emailError = validateEmail(email);
      if (emailError) {
        return fail(emailError, 400);
      }
      const updatedCount = await updateProfileEmailByAuthUserId({
        authUserId: user.id,
        email,
      });
      if (updatedCount === 0) {
        return fail("未找到对应的账号资料，请联系管理员", 404);
      }
      return json({ ok: true, email });
    } catch (err) {
      if (isAuthConfigError(err)) {
        return fail(err.message, 503, "auth_not_configured");
      }
      if (isDbNotConfiguredError(err)) {
        return fail(err.message, 503);
      }
      console.error("[auth callback POST]", err);
      return fail("邮箱确认失败，请返回个人设置重试", 500);
    }
  },
};

Deno.serve(defineFunction(handlers, "auth"));
