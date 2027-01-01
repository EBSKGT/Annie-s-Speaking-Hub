-- 0006: 邮箱认证对接与个人设置字段；目标分数放宽为 0–9 步长 0.5
-- 兼容迁移：只新增列/索引/放宽约束/回填，不删除旧表、旧列

-- ============================================================
-- 1. profiles：邮箱、头像、真实姓名、Supabase Auth 绑定
-- ============================================================
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS real_name TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS auth_user_id UUID;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_email_lower_unique_idx
  ON profiles (lower(email)) WHERE email IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_auth_user_id_unique_idx
  ON profiles (auth_user_id) WHERE auth_user_id IS NOT NULL;

-- ============================================================
-- 2. 目标分数：默认 6.5，范围 0–9、步长 0.5
-- ============================================================
ALTER TABLE profiles ALTER COLUMN target_score SET DEFAULT 6.5;
UPDATE profiles
SET target_score = 6.5
WHERE target_score IS NULL AND role = 'student';

ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_target_score_check;
ALTER TABLE profiles ADD CONSTRAINT profiles_target_score_check CHECK (
  target_score IS NULL OR (
    target_score >= 0 AND target_score <= 9
    AND target_score * 2 = floor(target_score * 2)
  )
);

ALTER TABLE practice_sessions DROP CONSTRAINT IF EXISTS practice_sessions_target_score_check;
ALTER TABLE practice_sessions ADD CONSTRAINT practice_sessions_target_score_check CHECK (
  target_score IS NULL OR (
    target_score >= 0 AND target_score <= 9
    AND target_score * 2 = floor(target_score * 2)
  )
);

ALTER TABLE practice_answers DROP CONSTRAINT IF EXISTS practice_answers_target_score_check;
ALTER TABLE practice_answers ADD CONSTRAINT practice_answers_target_score_check CHECK (
  target_score IS NULL OR (
    target_score >= 0 AND target_score <= 9
    AND target_score * 2 = floor(target_score * 2)
  )
);
