import { NextResponse } from "next/server";
import { requireApiRoles } from "@/lib/api-auth";
import { isDbNotConfiguredError } from "@/lib/db";
import {
  validateDisplayName,
  validateRealName,
} from "@/lib/profile-rules";
import { updateProfileBasicInfo } from "@/lib/settings";

export async function PATCH(request: Request) {
  const guard = await requireApiRoles(["student", "teacher", "admin"]);
  if ("response" in guard) return guard.response;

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

  try {
    const realName =
      typeof body.real_name === "string" ? body.real_name.trim() : "";
    const profile = await updateProfileBasicInfo({
      userId: guard.user.id,
      displayName: (body.display_name as string).trim(),
      realName: realName || null,
    });
    if (!profile) {
      return NextResponse.json({ error: "账号资料不存在" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, profile });
  } catch (err) {
    if (isDbNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[settings profile PATCH]", err);
    return NextResponse.json(
      { error: "保存基本信息失败，请稍后再试" },
      { status: 500 },
    );
  }
}
