import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("缺少 DATABASE_URL：请在 .env.local 中配置");
  process.exit(1);
}

const isLocal = /localhost|127\.0\.0\.1/.test(url);
const sql = postgres(url, {
  max: 1,
  prepare: false,
  ssl: isLocal ? false : "require",
  connect_timeout: 10,
});

const migrationsDir = path.join(process.cwd(), "db", "migrations");

async function main() {
  await sql`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;

  const appliedRows = await sql`SELECT name FROM schema_migrations`;
  const applied = new Set(appliedRows.map((row) => row.name));

  const files = (await readdir(migrationsDir))
    .filter((filename) => filename.endsWith(".sql"))
    .sort();

  for (const filename of files) {
    if (applied.has(filename)) {
      console.log(`跳过（已执行）: ${filename}`);
      continue;
    }

    const content = await readFile(path.join(migrationsDir, filename), "utf8");
    console.log(`执行迁移: ${filename}`);

    await sql.begin(async (tx) => {
      await tx.unsafe(content);
      await tx`INSERT INTO schema_migrations (name) VALUES (${filename})`;
    });

    console.log(`完成: ${filename}`);
  }

  console.log("数据库迁移完成。");
}

main()
  .catch((err) => {
    console.error("迁移失败:", err);
    process.exitCode = 1;
  })
  .finally(() => sql.end({ timeout: 5 }).catch(() => {}));
