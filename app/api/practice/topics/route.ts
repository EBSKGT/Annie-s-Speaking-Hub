import { NextResponse } from "next/server";
import { requireApiRoles } from "@/lib/api-auth";
import { isDbNotConfiguredError } from "@/lib/db";
import { loadPracticeTopics } from "@/lib/practice/data";

export async function GET(request: Request) {
  const guard = await requireApiRoles(["student", "teacher", "admin"]);
  if ("response" in guard) return guard.response;

  const { searchParams } = new URL(request.url);
  const partRaw = searchParams.get("part");
  if (partRaw !== null && partRaw !== "1") {
    return NextResponse.json(
      { error: "当前仅开放 P1 练习" },
      { status: 400 },
    );
  }

  try {
    const data = await loadPracticeTopics();
    return NextResponse.json(data);
  } catch (err) {
    if (isDbNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[practice topics GET]", err);
    return NextResponse.json(
      { error: "加载练习题目失败，请稍后再试" },
      { status: 500 },
    );
  }
}
