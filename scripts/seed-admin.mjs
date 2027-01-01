import { randomBytes, scrypt as scryptCallback } from "node:crypto";
import { promisify } from "node:util";
import postgres from "postgres";

const scrypt = promisify(scryptCallback);

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("缺少 DATABASE_URL：请在 .env.local 中配置");
  process.exit(1);
}

const username = (process.env.ADMIN_USERNAME ?? "").trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD ?? "";
const displayName = (process.env.ADMIN_NAME ?? "").trim() || username;

const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/;

if (!USERNAME_RE.test(username)) {
  console.error("ADMIN_USERNAME 需为 3–20 位字母、数字或下划线");
  process.exit(1);
}
if (password.length < 6 || password.length > 72) {
  console.error("ADMIN_PASSWORD 长度需为 6–72 位");
  process.exit(1);
}

async function hashPassword(plain) {
  const salt = randomBytes(16).toString("hex");
  const derived = await scrypt(plain, salt, 64);
  return `${salt}:${derived.toString("hex")}`;
}

const isLocal = /localhost|127\.0\.0\.1/.test(url);
const sql = postgres(url, {
  max: 1,
  prepare: false,
  ssl: isLocal ? false : "require",
  connect_timeout: 10,
});

async function main() {
  const passwordHash = await hashPassword(password);

  const adminId = await sql.begin(async (tx) => {
    const existing = await tx`
      SELECT id FROM users WHERE username = ${username} LIMIT 1
    `;

    if (existing.length > 0) {
      const id = existing[0].id;
      await tx`
        UPDATE users
        SET password_hash = ${passwordHash}, updated_at = now()
        WHERE id = ${id}
      `;
      await tx`
        INSERT INTO profiles (id, display_name, role, is_approved, is_active)
        VALUES (${id}, ${displayName}, 'admin', true, true)
        ON CONFLICT (id) DO UPDATE SET
          display_name = EXCLUDED.display_name,
          role = 'admin',
          is_approved = true,
          is_active = true,
          updated_at = now()
      `;
      return id;
    }

    const inserted = await tx`
      INSERT INTO users (username, password_hash)
      VALUES (${username}, ${passwordHash})
      RETURNING id
    `;
    const id = inserted[0].id;
    await tx`
      INSERT INTO profiles (id, display_name, role, is_approved, is_active)
      VALUES (${id}, ${displayName}, 'admin', true, true)
    `;
    return id;
  });

  console.log(`管理员已就绪: ${username}（id=${adminId}）`);
}

main()
  .catch((err) => {
    console.error("创建管理员失败:", err);
    process.exitCode = 1;
  })
  .finally(() => sql.end({ timeout: 5 }).catch(() => {}));
