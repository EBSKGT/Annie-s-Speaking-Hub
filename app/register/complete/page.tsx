import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import RegisterCompleteForm from "@/components/auth/register-complete-form";
import {
  getPendingProfileByToken,
  REG_COOKIE,
} from "@/lib/registration";

export default function RegisterCompletePage() {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center p-8 bg-slate-50 text-slate-900">
      <h1 className="text-2xl font-bold mb-2">完善注册资料</h1>
      <p className="text-slate-600 mb-6">最后一步：填写昵称和真实姓名</p>
      <Suspense
        fallback={<p className="text-slate-500">正在确认邮箱验证状态…</p>}
      >
        <CompleteView />
      </Suspense>
    </main>
  );
}

async function CompleteView() {
  const cookieStore = await cookies();
  const token = cookieStore.get(REG_COOKIE)?.value ?? "";
  const pending = await getPendingProfileByToken(token);
  if (!pending) {
    redirect("/");
  }
  return (
    <RegisterCompleteForm
      email={pending.email ?? ""}
      role={pending.role}
      defaultDisplayName={pending.display_name}
    />
  );
}
