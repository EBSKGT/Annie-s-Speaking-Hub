import { BackLink } from "@/components/nav-link";

export default function NotFound() {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center gap-4 bg-slate-50 p-8 text-slate-900">
      <h1 className="text-2xl font-bold">页面不存在</h1>
      <p className="text-sm text-slate-500">
        你访问的页面不存在或已被移除。
      </p>
      <BackLink href="/" label="返回首页" />
    </main>
  );
}
