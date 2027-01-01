import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  createSession,
  SESSION_COOKIE,
  sessionCookieOptions,
  type Role,
} from "@/lib/auth";
import { getDb, isDbNotConfiguredError } from "@/lib/db";
import {
  validateDisplayName,
  validateRealName,
} from "@/lib/profile-rules";
import {
  getPendingProfileByToken,
  REG_COOKIE,
  regCookieOptions,
  RegistrationError,
  stripPendingRegistrationFields,
  validateInviteCodeRow,
  type InviteCodeRow,
} from "@/lib/registration";

type LockedProfileRow = {
  id: number;
  role: Role;
  extra: unknown;
};

type CompletedProfileRow = {
  id: number;
  username: string;
  display_name: string;
  real_name: string;
  role: Role;
  email: string | null;
};

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "请求格式不正确" }, { status: 400 });
  }

  const displayNameError = validateDisplayName(body.display_name);
  if (displayNameError) {
    return NextResponse.json({ error: displayNameError }, { status: 400 });
  }
  const realNameError = validateRealName(body.real_name);
  if (realNameError) {
    return NextResponse.json({ error: realNameError }, { status: 400 });
  }
  const displayName = (body.display_name as string).trim();
  const realName = (body.real_name as string).trim();

  const cookieStore = await cookies();
  const regToken = cookieStore.get(REG_COOKIE)?.value ?? "";
  if (!regToken) {
    return NextResponse.json(
      {
        error: "注册验证已失效，请重新完成邮箱验证码验证",
        code: "reg_expired",
      },
      { status: 401 },
    );
  }

  try {
    const pending = await getPendingProfileByToken(regToken);
    if (!pending) {
      return NextResponse.json(
        {
          error: "注册验证已过期或失效，请重新完成邮箱验证码验证",
          code: "reg_expired",
        },
        { status: 401 },
      );
    }

    const db = await getDb();
    const completed = await db.begin(async (tx) => {
      const lockedRows = await tx<LockedProfileRow[]>`
        SELECT id, role, extra FROM profiles WHERE id = ${pending.id} FOR UPDATE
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
            real_name = ${realName},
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
      const res = NextResponse.json({
        ok: true,
        pendingApproval: true,
        message:
          "注册完成！教师账号需要管理员审批，通过后请使用邮箱和密码登录。",
      });
      res.cookies.set(REG_COOKIE, "", { ...regCookieOptions, maxAge: 0 });
      return res;
    }

    const { token } = await createSession(completed.id);
    const res = NextResponse.json({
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
    res.cookies.set(REG_COOKIE, "", { ...regCookieOptions, maxAge: 0 });
    res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions);
    return res;
  } catch (err) {
    if (err instanceof RegistrationError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      );
    }
    if (isDbNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[register complete]", err);
    return NextResponse.json(
      { error: "保存注册资料失败，请稍后重试" },
      { status: 500 },
    );
  }
}
