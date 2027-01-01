-- 0003: 区分 uploader 与内容来源 origin；材料原文件/拆分件结构；学习内容层级表
-- 兼容迁移：不删除旧表、不删除旧列

-- ============================================================
-- 1. materials：uploader / origin / 原文件与拆分件
-- ============================================================
ALTER TABLE materials ADD COLUMN IF NOT EXISTS uploader TEXT;
ALTER TABLE materials ADD COLUMN IF NOT EXISTS origin TEXT;
ALTER TABLE materials ADD COLUMN IF NOT EXISTS is_original BOOLEAN;
ALTER TABLE materials ADD COLUMN IF NOT EXISTS parent_id UUID REFERENCES materials(id) ON DELETE CASCADE;
ALTER TABLE materials ADD COLUMN IF NOT EXISTS content_type TEXT;

-- 回填已有记录
UPDATE materials m
SET uploader = COALESCE(
  (SELECT p.display_name FROM profiles p WHERE p.id = m.uploaded_by),
  CASE WHEN m.source = 'ai_generated' THEN 'AI' ELSE '未知' END
)
WHERE uploader IS NULL;

UPDATE materials
SET origin = CASE WHEN source = 'ai_generated' THEN 'ai' ELSE 'human' END
WHERE origin IS NULL;

UPDATE materials SET is_original = true WHERE is_original IS NULL;

ALTER TABLE materials ALTER COLUMN uploader SET NOT NULL;
ALTER TABLE materials ALTER COLUMN origin SET NOT NULL;
ALTER TABLE materials ALTER COLUMN origin SET DEFAULT 'human';
ALTER TABLE materials ALTER COLUMN is_original SET NOT NULL;
ALTER TABLE materials ALTER COLUMN is_original SET DEFAULT true;

ALTER TABLE materials ADD CONSTRAINT materials_origin_check CHECK (origin IN ('human', 'ai'));
ALTER TABLE materials ADD CONSTRAINT materials_content_type_check
  CHECK (content_type IS NULL OR content_type IN ('question', 'corpus', 'handout'));
ALTER TABLE materials ADD CONSTRAINT materials_original_split_check CHECK (
  (is_original AND parent_id IS NULL AND content_type IS NULL)
  OR
  (NOT is_original AND parent_id IS NOT NULL AND content_type IS NOT NULL AND uploader = 'AI' AND origin = 'ai')
);

CREATE INDEX IF NOT EXISTS materials_parent_id_idx ON materials (parent_id);

-- 只有 parse_status = 'parsed' 的原文件才允许生成拆分件
CREATE OR REPLACE FUNCTION enforce_material_split_parent()
RETURNS TRIGGER AS $$
DECLARE parent_row RECORD;
BEGIN
  IF NEW.is_original THEN
    RETURN NEW;
  END IF;

  SELECT id, is_original, parse_status
  INTO parent_row
  FROM materials
  WHERE id = NEW.parent_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION '拆分件的父材料不存在';
  END IF;
  IF NOT parent_row.is_original THEN
    RAISE EXCEPTION '拆分件只能挂在原文件下';
  END IF;
  IF parent_row.parse_status <> 'parsed' THEN
    RAISE EXCEPTION '仅当原文件解析完成（parse_status = parsed）后才能生成拆分件';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS materials_split_parent_guard ON materials;
CREATE TRIGGER materials_split_parent_guard
BEFORE INSERT OR UPDATE ON materials
FOR EACH ROW EXECUTE FUNCTION enforce_material_split_parent();

-- ============================================================
-- 2. 学习内容层级：topics -> questions -> corpus_items / handouts
-- ============================================================
CREATE TABLE IF NOT EXISTS topics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  part SMALLINT NOT NULL CHECK (part IN (1, 2, 3)),
  year INTEGER NOT NULL,
  quarter SMALLINT NOT NULL CHECK (quarter BETWEEN 1 AND 3),
  title TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  extra JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS topics_part_season_idx ON topics (part, year, quarter);

-- 兼容调整旧 questions 表：新增 topic_id / question_text，旧列 topic 改为可空保留
ALTER TABLE questions ADD COLUMN IF NOT EXISTS topic_id UUID REFERENCES topics(id) ON DELETE CASCADE;
ALTER TABLE questions ADD COLUMN IF NOT EXISTS question_text TEXT;
ALTER TABLE questions ALTER COLUMN topic DROP NOT NULL;
CREATE INDEX IF NOT EXISTS questions_topic_id_idx ON questions (topic_id);

CREATE TABLE IF NOT EXISTS corpus_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  uploader TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('human', 'ai')),
  material_id UUID REFERENCES materials(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  extra JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS corpus_items_question_id_idx ON corpus_items (question_id);
CREATE INDEX IF NOT EXISTS corpus_items_material_id_idx ON corpus_items (material_id);

CREATE TABLE IF NOT EXISTS handouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  content TEXT,
  file_id UUID REFERENCES materials(id) ON DELETE SET NULL,
  topic_id UUID REFERENCES topics(id) ON DELETE SET NULL,
  question_id UUID REFERENCES questions(id) ON DELETE SET NULL,
  uploader TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('human', 'ai')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  CHECK (content IS NOT NULL OR file_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS handouts_topic_id_idx ON handouts (topic_id);
CREATE INDEX IF NOT EXISTS handouts_question_id_idx ON handouts (question_id);
CREATE INDEX IF NOT EXISTS handouts_file_id_idx ON handouts (file_id);

-- 开启 RLS（服务端 postgres 角色 bypass RLS）
ALTER TABLE topics ENABLE ROW LEVEL SECURITY;
ALTER TABLE corpus_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE handouts ENABLE ROW LEVEL SECURITY;
