-- 材料池批量上传：题型、内容标签、来源及后续拆分预留字段
-- 兼容已有数据：只新增列并回填，不删除旧列（category 继续保留）

ALTER TABLE materials ADD COLUMN IF NOT EXISTS part SMALLINT;
ALTER TABLE materials ADD COLUMN IF NOT EXISTS has_questions BOOLEAN;
ALTER TABLE materials ADD COLUMN IF NOT EXISTS has_corpus BOOLEAN;
ALTER TABLE materials ADD COLUMN IF NOT EXISTS has_handout BOOLEAN;
ALTER TABLE materials ADD COLUMN IF NOT EXISTS source TEXT;
ALTER TABLE materials ADD COLUMN IF NOT EXISTS split_status TEXT;
ALTER TABLE materials ADD COLUMN IF NOT EXISTS split_error TEXT;
ALTER TABLE materials ADD COLUMN IF NOT EXISTS split_at TIMESTAMPTZ;

-- 回填旧数据
UPDATE materials
SET part = CASE category
  WHEN 'p2_bank' THEN 2
  WHEN 'p3_bank' THEN 3
  ELSE 1
END
WHERE part IS NULL;

UPDATE materials SET has_questions = true WHERE has_questions IS NULL;
UPDATE materials SET has_corpus = false WHERE has_corpus IS NULL;
UPDATE materials SET has_handout = false WHERE has_handout IS NULL;
UPDATE materials SET source = 'teacher_upload' WHERE source IS NULL;
UPDATE materials SET split_status = 'not_started' WHERE split_status IS NULL;

-- 约束与默认值
ALTER TABLE materials ALTER COLUMN part SET NOT NULL;
ALTER TABLE materials ALTER COLUMN has_questions SET NOT NULL;
ALTER TABLE materials ALTER COLUMN has_questions SET DEFAULT false;
ALTER TABLE materials ALTER COLUMN has_corpus SET NOT NULL;
ALTER TABLE materials ALTER COLUMN has_corpus SET DEFAULT false;
ALTER TABLE materials ALTER COLUMN has_handout SET NOT NULL;
ALTER TABLE materials ALTER COLUMN has_handout SET DEFAULT false;
ALTER TABLE materials ALTER COLUMN source SET NOT NULL;
ALTER TABLE materials ALTER COLUMN source SET DEFAULT 'teacher_upload';
ALTER TABLE materials ALTER COLUMN split_status SET NOT NULL;
ALTER TABLE materials ALTER COLUMN split_status SET DEFAULT 'not_started';

ALTER TABLE materials ADD CONSTRAINT materials_part_check CHECK (part IN (1, 2, 3));
ALTER TABLE materials ADD CONSTRAINT materials_source_check CHECK (source IN ('teacher_upload', 'ai_generated'));
ALTER TABLE materials ADD CONSTRAINT materials_split_status_check CHECK (split_status IN ('not_started', 'processing', 'done', 'failed'));

CREATE INDEX IF NOT EXISTS materials_part_idx ON materials (part);
CREATE INDEX IF NOT EXISTS materials_source_idx ON materials (source);
