-- 0001_init.sql
-- 模块 1：账号/角色/审批 + 班级/材料/题库/作业/练习 基础表结构
-- 兼容已有 users / sessions 表与数据；新业务表统一 UUID 主键 + extra jsonb 扩展字段

-- ============================================================
-- 账号与会话（沿用现有 users / sessions）
-- ============================================================
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id);

-- ============================================================
-- 班级与用户资料
-- ============================================================
CREATE TABLE IF NOT EXISTS classes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  course_system TEXT NOT NULL DEFAULT 'IELTS',
  grade TEXT,
  teacher_id INTEGER,
  join_code TEXT UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  extra JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS profiles (
  id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  student_no TEXT UNIQUE,
  role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'teacher', 'admin')),
  is_approved BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  class_id UUID REFERENCES classes(id) ON DELETE SET NULL,
  target_score NUMERIC(2, 1) CHECK (target_score IS NULL OR target_score IN (6, 6.5, 7, 8, 9)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  extra JSONB NOT NULL DEFAULT '{}'::jsonb
);

ALTER TABLE classes DROP CONSTRAINT IF EXISTS classes_teacher_id_fkey;
ALTER TABLE classes
  ADD CONSTRAINT classes_teacher_id_fkey
  FOREIGN KEY (teacher_id) REFERENCES profiles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS profiles_role_idx ON profiles (role);
CREATE INDEX IF NOT EXISTS profiles_class_id_idx ON profiles (class_id);

-- 把现有 users.role 迁移到 profiles 后移除旧字段
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'users'
      AND column_name = 'role'
  ) THEN
    INSERT INTO profiles (id, display_name, role, is_approved, is_active)
    SELECT
      id,
      username,
      CASE WHEN role IN ('student', 'teacher', 'admin') THEN role ELSE 'student' END,
      true,
      true
    FROM users
    ON CONFLICT (id) DO NOTHING;

    ALTER TABLE users DROP COLUMN role;
  END IF;
END $$;

-- 兜底：为没有 profiles 记录的已有用户补建（默认学生，已通过）
INSERT INTO profiles (id, display_name, role, is_approved, is_active)
SELECT u.id, u.username, 'student', true, true
FROM users u
WHERE NOT EXISTS (SELECT 1 FROM profiles p WHERE p.id = u.id)
ON CONFLICT (id) DO NOTHING;

-- ============================================================
-- 教师邀请码
-- ============================================================
CREATE TABLE IF NOT EXISTS teacher_invite_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  created_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ,
  max_uses INTEGER NOT NULL DEFAULT 1 CHECK (max_uses > 0),
  used_count INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  extra JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS teacher_invite_codes_active_idx
  ON teacher_invite_codes (code) WHERE is_active;

-- ============================================================
-- 材料池
-- ============================================================
CREATE TABLE IF NOT EXISTS materials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  -- 预留：p1_bank / p2_bank / p3_bank / handout / corpus / media / reading 等
  category TEXT NOT NULL DEFAULT 'p1_bank',
  original_filename TEXT NOT NULL,
  storage_bucket TEXT NOT NULL DEFAULT 'materials',
  storage_path TEXT NOT NULL,
  mime_type TEXT,
  file_size BIGINT,
  uploaded_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  parse_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (parse_status IN ('pending', 'parsing', 'parsed', 'failed', 'confirmed')),
  parse_error TEXT,
  parsed_data JSONB,
  parsed_at TIMESTAMPTZ,
  parsed_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (storage_bucket, storage_path)
);

CREATE INDEX IF NOT EXISTS materials_category_idx ON materials (category, parse_status);
CREATE INDEX IF NOT EXISTS materials_uploaded_by_idx ON materials (uploaded_by);

-- ============================================================
-- 题库：questions（主题级） / question_items（子问题）
-- 一年三季：Q1=1–4月，Q2=5–8月，Q3=9–12月
-- ============================================================
CREATE TABLE IF NOT EXISTS questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  part SMALLINT NOT NULL DEFAULT 1 CHECK (part IN (1, 2, 3)),
  material_id UUID REFERENCES materials(id) ON DELETE SET NULL,
  topic TEXT NOT NULL,
  topic_zh TEXT,
  region TEXT NOT NULL DEFAULT 'unspecified'
    CHECK (region IN ('mainland', 'overseas', 'unspecified')),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'published', 'archived')),
  identity_key TEXT UNIQUE,
  first_seen_year INTEGER,
  first_seen_quarter SMALLINT CHECK (first_seen_quarter IS NULL OR first_seen_quarter BETWEEN 1 AND 3),
  last_seen_year INTEGER,
  last_seen_quarter SMALLINT CHECK (last_seen_quarter IS NULL OR last_seen_quarter BETWEEN 1 AND 3),
  created_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  confirmed_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  extra JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS questions_part_status_idx ON questions (part, status);
CREATE INDEX IF NOT EXISTS questions_last_seen_idx ON questions (last_seen_year, last_seen_quarter);

CREATE TABLE IF NOT EXISTS question_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  part SMALLINT NOT NULL DEFAULT 1 CHECK (part IN (1, 2, 3)),
  -- 预留：p1_subquestion / p2_cue_card / p2_bullet / p3_followup 等
  kind TEXT NOT NULL DEFAULT 'p1_subquestion',
  prompt TEXT NOT NULL,
  prompt_zh TEXT,
  order_index INTEGER NOT NULL DEFAULT 0,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (question_id, order_index)
);

CREATE INDEX IF NOT EXISTS question_items_question_idx ON question_items (question_id);

-- 每个季度出现记录，支持“消失后再次出现”更新身份与季度
CREATE TABLE IF NOT EXISTS question_occurrences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  material_id UUID REFERENCES materials(id) ON DELETE SET NULL,
  exam_year INTEGER NOT NULL,
  exam_quarter SMALLINT NOT NULL CHECK (exam_quarter BETWEEN 1 AND 3),
  region TEXT NOT NULL DEFAULT 'unspecified'
    CHECK (region IN ('mainland', 'overseas', 'unspecified')),
  is_new BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (question_id, exam_year, exam_quarter, region)
);

CREATE INDEX IF NOT EXISTS question_occurrences_question_idx ON question_occurrences (question_id);
CREATE INDEX IF NOT EXISTS question_occurrences_season_idx ON question_occurrences (exam_year, exam_quarter);

-- ============================================================
-- 应用设置（如 current_season）
-- ============================================================
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL
);

INSERT INTO app_settings (key, value)
VALUES (
  'current_season',
  jsonb_build_object(
    'year', EXTRACT(YEAR FROM now())::int,
    'quarter', CASE
      WHEN EXTRACT(MONTH FROM now())::int <= 4 THEN 1
      WHEN EXTRACT(MONTH FROM now())::int <= 8 THEN 2
      ELSE 3
    END
  )
)
ON CONFLICT (key) DO NOTHING;

-- ============================================================
-- 作业
-- ============================================================
CREATE TABLE IF NOT EXISTS assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id UUID REFERENCES classes(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  part SMALLINT NOT NULL DEFAULT 1 CHECK (part IN (1, 2, 3)),
  due_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  extra JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS assignments_class_idx ON assignments (class_id, status);

CREATE TABLE IF NOT EXISTS assignment_questions (
  assignment_id UUID NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  order_index INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (assignment_id, question_id)
);

-- ============================================================
-- 练习场次与作答
-- ============================================================
CREATE TABLE IF NOT EXISTS practice_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  assignment_id UUID REFERENCES assignments(id) ON DELETE SET NULL,
  part SMALLINT NOT NULL DEFAULT 1 CHECK (part IN (1, 2, 3)),
  mode TEXT NOT NULL DEFAULT 'free' CHECK (mode IN ('free', 'assignment')),
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'abandoned')),
  total_questions INTEGER NOT NULL DEFAULT 0 CHECK (total_questions >= 0),
  selected_question_ids UUID[] NOT NULL DEFAULT '{}',
  target_score NUMERIC(2, 1) CHECK (target_score IS NULL OR target_score IN (6, 6.5, 7, 8, 9)),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  teacher_feedback TEXT,
  reviewed_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  extra JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS practice_sessions_student_idx ON practice_sessions (student_id, status);
CREATE INDEX IF NOT EXISTS practice_sessions_assignment_idx ON practice_sessions (assignment_id);

CREATE TABLE IF NOT EXISTS practice_answers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES practice_sessions(id) ON DELETE CASCADE,
  question_id UUID REFERENCES questions(id) ON DELETE SET NULL,
  item_id UUID REFERENCES question_items(id) ON DELETE SET NULL,
  position INTEGER NOT NULL,
  prompt_snapshot TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'recorded', 'transcribed', 'scored', 'skipped')),
  audio_path TEXT,
  audio_mime TEXT,
  audio_duration_ms INTEGER,
  audio_size_bytes BIGINT,
  transcript_raw TEXT,
  transcript_final TEXT,
  transcript_confirmed BOOLEAN NOT NULL DEFAULT false,
  timing_data JSONB,
  scoring_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (scoring_status IN ('pending', 'processing', 'done', 'failed')),
  scoring_error TEXT,
  score JSONB,
  overall_band NUMERIC(2, 1),
  target_score NUMERIC(2, 1) CHECK (target_score IS NULL OR target_score IN (6, 6.5, 7, 8, 9)),
  teacher_comment TEXT,
  teacher_band NUMERIC(2, 1),
  reviewed_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (session_id, position)
);

CREATE INDEX IF NOT EXISTS practice_answers_session_idx ON practice_answers (session_id);

-- ============================================================
-- 开启 RLS（服务端 postgres 角色 bypass RLS；防止 Supabase anon 直接读写）
-- ============================================================
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE teacher_invite_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE question_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE question_occurrences ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignment_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE practice_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE practice_answers ENABLE ROW LEVEL SECURITY;
