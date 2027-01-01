import { NextResponse } from "next/server";
import { requireApiRoles } from "@/lib/api-auth";
import { isDbNotConfiguredError } from "@/lib/db";
import { listTopics } from "@/lib/learning";

export async function GET(request: Request) {
  const guard = await requireApiRoles(["student", "teacher", "admin"]);
  if ("response" in guard) return guard.response;

  const { searchParams } = new URL(request.url);
  const partRaw = searchParams.get("part");
  const yearRaw = searchParams.get("year");
  const quarterRaw = searchParams.get("quarter");

  const part = partRaw === null ? null : Number(partRaw);
  const year = yearRaw === null ? null : Number(yearRaw);
  const quarter = quarterRaw === null ? null : Number(quarterRaw);

  if (part !== null && !(part === 1 || part === 2 || part === 3)) {
    return NextResponse.json({ error: "part 参数不正确" }, { status: 400 });
  }
  if (year !== null && !Number.isInteger(year)) {
    return NextResponse.json({ error: "year 参数不正确" }, { status: 400 });
  }
  if (quarter !== null && !(quarter === 1 || quarter === 2 || quarter === 3)) {
    return NextResponse.json({ error: "quarter 参数不正确" }, { status: 400 });
  }

  try {
    const topics = await listTopics({ part, year, quarter });
    return NextResponse.json({ topics });
  } catch (err) {
    if (isDbNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[topics GET]", err);
    return NextResponse.json(
      { error: "服务器出错了，请稍后再试" },
      { status: 500 },
    );
  }
}
