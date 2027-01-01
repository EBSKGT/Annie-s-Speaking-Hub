import { NextResponse } from "next/server";
import { getAdminForApi } from "@/lib/admin";
import { getDb } from "@/lib/db";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await getAdminForApi();
  if ("response" in guard) return guard.response;

  const { id } = await params;
  const userId = Number(id);
  if (!Number.isInteger(userId) || userId <= 0) {
    return NextResponse.json({ error: "用户 ID 不正确" }, { status: 400 });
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
      return NextResponse.json({ error: "用户不存在" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[admin/approve]", err);
    return NextResponse.json(
      { error: "服务器出错了，请稍后再试" },
      { status: 500 },
    );
  }
}
