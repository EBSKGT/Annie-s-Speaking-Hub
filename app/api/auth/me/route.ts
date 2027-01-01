import { NextResponse } from "next/server";
import { getSessionToken, getUserByToken } from "@/lib/auth";
import { isDbNotConfiguredError } from "@/lib/db";

export async function GET() {
  // 读取 Cookie 放在 try 之外：让 Next.js 在预渲染时能正确识别这是请求时数据
  const token = await getSessionToken();
  if (!token) {
    return NextResponse.json({ error: "未登录" }, { status: 401 });
  }

  try {
    const user = await getUserByToken(token);
    if (!user) {
      return NextResponse.json({ error: "未登录" }, { status: 401 });
    }
    return NextResponse.json({ user });
  } catch (err) {
    if (isDbNotConfiguredError(err)) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[me]", err);
    return NextResponse.json(
      { error: "服务器出错了，请稍后再试" },
      { status: 500 },
    );
  }
}
