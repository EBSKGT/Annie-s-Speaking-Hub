import { Suspense } from "react";
import SettingsClient from "@/components/settings/settings-client";
import { homePathForRole, requireRole } from "@/lib/auth";
import { getSettingsProfile } from "@/lib/settings";

export default function SettingsPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-900 sm:p-8">
      <Suspense fallback={<p className="text-slate-500">正在确认登录状态…</p>}>
        <SettingsLoader />
      </Suspense>
    </main>
  );
}

async function SettingsLoader() {
  const user = await requireRole(["student", "teacher", "admin"]);
  const profile = await getSettingsProfile(user.id);
  if (!profile) {
    return (
      <div className="mx-auto max-w-2xl rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        无法加载个人资料，请刷新重试或联系管理员。
      </div>
    );
  }
  return (
    <SettingsClient
      profile={profile}
      homePath={homePathForRole(user.role)}
    />
  );
}
