-- 0008: 主题配色、班级成员/班徽、口语作业方向与固定题目、作业提交与批改
-- 兼容迁移：只新增列/表/索引/约束，不删除旧表、旧列或已有数据

-- ============================================================
-- 1. profiles：主题配色（blue-pink / red-white / blue-white）
-- ============================================================
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS theme TEXT;
UPDATE profiles SET theme = 'blue-pink' WHERE theme IS NULL;
ALTER TABLE profiles ALTER COLUMN theme SET DEFAULT 'blue-pink';
ALTER TABLE profiles ALTER COLUMN theme SET NOT NULL;
ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_theme_check;
ALTER TABLE profiles ADD CONSTRAINT profiles_theme_check
  CHECK (theme IN ('blue-pink', 'red-white', 'blue-white'));

-- ============================================================
-- 2. classes：班徽图片地址
-- ============================================================
ALTER TABLE classes ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE classes ADD COLUMN IF NOT EXISTS description TEXT;
CREATE INDEX IF NOT EXISTS classes_teacher_id_idx ON classes (teacher_id);

-- ============================================================
-- 3. class_members：班级成员（学生通过班级码加入，可加入多个班级）
--    兼容保留 profiles.class_id（记录最近加入的班级）
-- ============================================================
CREATE TABLE IF NOT EXISTS class_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (class_id, student_id)
);

CREATE INDEX IF NOT EXISTS class_members_student_idx ON class_members (student_id);
CREATE INDEX IF NOT EXISTS class_members_class_idx ON class_members (class_id);

-- ============================================================
-- 4. assignments：作业方向（练习/考试/学习）、固定题量与题目范围
-- ============================================================
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS direction TEXT;
UPDATE assignments SET direction = 'practice' WHERE direction IS NULL;
ALTER TABLE assignments ALTER COLUMN direction SET DEFAULT 'practice';
ALTER TABLE assignments ALTER COLUMN direction SET NOT NULL;
ALTER TABLE assignments DROP CONSTRAINT IF EXISTS assignments_direction_check;
ALTER TABLE assignments ADD CONSTRAINT assignments_direction_check
  CHECK (direction IN ('practice', 'exam', 'learn'));

ALTER TABLE assignments ADD COLUMN IF NOT EXISTS total_questions INTEGER;
UPDATE assignments SET total_questions = 0 WHERE total_questions IS NULL;
ALTER TABLE assignments ALTER COLUMN total_questions SET DEFAULT 0;
ALTER TABLE assignments ALTER COLUMN total_questions SET NOT NULL;
ALTER TABLE assignments DROP CONSTRAINT IF EXISTS assignments_total_questions_check;
ALTER TABLE assignments ADD CONSTRAINT assignments_total_questions_check
  CHECK (total_questions >= 0);

ALTER TABLE assignments ADD COLUMN IF NOT EXISTS topic_ids UUID[] NOT NULL DEFAULT '{}';
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS question_ids UUID[] NOT NULL DEFAULT '{}';

CREATE INDEX IF NOT EXISTS assignments_created_by_idx ON assignments (created_by);

-- ============================================================
-- 5. assignment_submissions：学生作业提交与老师批改
-- ============================================================
CREATE TABLE IF NOT EXISTS assignment_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id UUID NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  session_id UUID REFERENCES practice_sessions(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'submitted',
  review_status TEXT NOT NULL DEFAULT 'pending',
  teacher_feedback TEXT,
  reviewed_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (assignment_id, student_id)
);

ALTER TABLE assignment_submissions DROP CONSTRAINT IF EXISTS assignment_submissions_status_check;
ALTER TABLE assignment_submissions ADD CONSTRAINT assignment_submissions_status_check
  CHECK (status IN ('submitted'));
ALTER TABLE assignment_submissions DROP CONSTRAINT IF EXISTS assignment_submissions_review_status_check;
ALTER TABLE assignment_submissions ADD CONSTRAINT assignment_submissions_review_status_check
  CHECK (review_status IN ('pending', 'graded'));

CREATE INDEX IF NOT EXISTS assignment_submissions_assignment_idx
  ON assignment_submissions (assignment_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS assignment_submissions_student_idx
  ON assignment_submissions (student_id, submitted_at DESC);

-- ============================================================
-- 6. 开启 RLS（服务端 postgres 角色 bypass RLS；防止 anon 直接读写）
-- ============================================================
ALTER TABLE class_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignment_submissions ENABLE ROW LEVEL SECURITY;
