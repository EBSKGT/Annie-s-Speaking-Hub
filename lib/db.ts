import "server-only";
import postgres from "postgres";

export type Sql = ReturnType<typeof postgres>;

let client: Sql | null = null;

function connect(): Sql {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("数据库未配置：请在 .env.local 中设置 DATABASE_URL");
  }
  const isLocal = /localhost|127\.0\.0\.1/.test(url);
  return postgres(url, {
    // 留出少量并发连接；max: 1 时 Promise.all 并发查询会排队卡住
    max: 3,
    prepare: false,
    ssl: isLocal ? false : "require",
    connect_timeout: 10,
  });
}

/**
 * 获取数据库连接。表结构由 `npm run db:migrate` 管理，不在运行时自动建表。
 */
export async function getDb(): Promise<Sql> {
  if (!client) {
    client = connect();
  }
  return client;
}

export function isDbNotConfiguredError(err: unknown): err is Error {
  return err instanceof Error && err.message.startsWith("数据库未配置");
}
