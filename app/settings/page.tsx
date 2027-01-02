"use client";

import { LoadingState } from "@/components/loading-state";
import { useEffect, useState, type ComponentProps } from "react";
import SettingsClient from "@/components/settings/settings-client";
import { apiFetch } from "@/lib/api-client";
import {
  RequireAuth,
  homePathForRole,
  type AuthUser,
} from "@/lib/auth-client";

type Profile = ComponentProps<typeof SettingsClient>["profile"];

function SettingsLoader({ user }: { user: AuthUser }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    apiFetch("/api/settings/profile")
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error ?? "无法加载个人资料，请刷新重试或联系管理员。");
        }
        if (active) {
          setProfile((data.profile as Profile) ?? null);
          if (!data.profile) {
            setError("无法加载个人资料，请刷新重试或联系管理员。");
          }
        }
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "无法加载个人资料，请刷新重试或联系管理员。",
          );
        }
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  if (error) {
    return (
      <div className="mx-auto max-w-2xl rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 space-y-2">
        <p>{error}</p>
        <button
          type="button"
          onClick={() => {
            setError("");
            setReloadKey((value) => value + 1);
          }}
          className="rounded border border-red-300 bg-white px-3 py-1 text-red-700 hover:bg-red-50"
        >
          重试
        </button>
      </div>
    );
  }
  if (!profile) {
    return <LoadingState label="正在加载个人资料…" />;
  }
  return (
    <SettingsClient profile={profile} homePath={homePathForRole(user.role)} />
  );
}

export default function SettingsPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-900 sm:p-8">
      <RequireAuth roles={["student", "teacher", "admin"]}>
        {(user) => <SettingsLoader user={user} />}
      </RequireAuth>
    </main>
  );
}
