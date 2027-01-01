import { NextResponse } from "next/server";
import {
  destroySession,
  getSessionToken,
  SESSION_COOKIE,
  sessionCookieOptions,
} from "@/lib/auth";

export async function POST() {
  try {
    const token = await getSessionToken();
    if (token) {
      await destroySession(token);
    }
  } catch (err) {
    // 即使数据库暂时不可用，也要把浏览器里的 Cookie 清掉
    console.error("[logout]", err);
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", {
    ...sessionCookieOptions,
    maxAge: 0,
  });
  return res;
}
