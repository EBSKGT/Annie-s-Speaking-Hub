import { NextResponse } from "next/server";
import { getAdminForApi, listAdminUsers } from "@/lib/admin";

export async function GET() {
  const guard = await getAdminForApi();
  if ("response" in guard) return guard.response;

  try {
    const users = await listAdminUsers();
    return NextResponse.json({ users });
  } catch (err) {
    console.error("[admin/users]", err);
    return NextResponse.json(
      { error: "服务器出错了，请稍后再试" },
      { status: 500 },
    );
  }
}
