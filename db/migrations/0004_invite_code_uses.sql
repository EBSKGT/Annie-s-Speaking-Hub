-- 0004: 教师邀请码使用记录（哪个账号用了哪个邀请码、何时使用）

CREATE TABLE IF NOT EXISTS teacher_invite_code_uses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code_id UUID NOT NULL REFERENCES teacher_invite_codes(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  used_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id)
);

CREATE INDEX IF NOT EXISTS teacher_invite_code_uses_code_id_idx
  ON teacher_invite_code_uses (code_id);

ALTER TABLE teacher_invite_code_uses ENABLE ROW LEVEL SECURITY;
