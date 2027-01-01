import postgres from "npm:postgres@4.4.0";

export type Sql = ReturnType<typeof postgres>;

let client: Sql | null = null;

function connect(): Sql {
  const url = Deno.env.get("DATABASE_URL");
  if (!url) {
    throw new Error(
      "数据库未配置：请在 Supabase Edge Functions Secrets 中设置 DATABASE_URL",
    );
  }
  const isLocal = /localhost|127\.0\.0\.1/.test(url);
  return postgres(url, {
    max: 3,
    prepare: false,
    ssl: isLocal ? false : "require",
    connect_timeout: 10,
  });
}

/** 获取数据库连接（与原有 Next.js 服务端逻辑共用同一套表结构） */
export async function getDb(): Promise<Sql> {
  if (!client) {
    client = connect();
  }
  return client;
}

export function isDbNotConfiguredError(err: unknown): err is Error {
  return err instanceof Error && err.message.startsWith("数据库未配置");
}
