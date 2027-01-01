import "server-only";
import postgres from "postgres";

type Sql = ReturnType<typeof postgres>;

let client: Sql | null = null;
let schemaReady: Promise<void> | null = null;

function connect(): Sql {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("数据库未配置：请在 .env.local 中设置 DATABASE_URL");
  }
  const isLocal = /localhost|127\.0\.0\.1/.test(url);
  return postgres(url, {
    max: 1,
    prepare: false,
    ssl: isLocal ? false : "require",
    connect_timeout: 10,
  });
}

async function ensureSchema(sql: Sql) {
  await sql`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('student', 'teacher')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id)`;
}

/**
 * 获取数据库连接；首次调用时自动建表（CREATE TABLE IF NOT EXISTS）。
 */
export async function getDb(): Promise<Sql> {
  if (!client) {
    client = connect();
  }
  if (!schemaReady) {
    schemaReady = ensureSchema(client).catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  await schemaReady;
  return client;
}

export function isDbNotConfiguredError(err: unknown): err is Error {
  return err instanceof Error && err.message.startsWith("数据库未配置");
}
