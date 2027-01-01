-- 0005: 材料上传必填季度（后续可修改）；解析/发布 AI 拆分件支持
-- 兼容迁移：只新增列/回填/放宽触发器，不删除旧表、旧列

-- ============================================================
-- 1. materials：季度字段与确认人
-- ============================================================
ALTER TABLE materials ADD COLUMN IF NOT EXISTS year INTEGER;
ALTER TABLE materials ADD COLUMN IF NOT EXISTS quarter SMALLINT;

-- 已有材料按当前季度回填
UPDATE materials
SET year = COALESCE(
      year,
      (SELECT (value->>'year')::int FROM app_settings WHERE key = 'current_season')
    ),
    quarter = COALESCE(
      quarter,
      (SELECT (value->>'quarter')::smallint FROM app_settings WHERE key = 'current_season')
    )
WHERE year IS NULL OR quarter IS NULL;

UPDATE materials SET year = 2026 WHERE year IS NULL;
UPDATE materials SET quarter = 1 WHERE quarter IS NULL;

ALTER TABLE materials ALTER COLUMN year SET NOT NULL;
ALTER TABLE materials ALTER COLUMN quarter SET NOT NULL;
ALTER TABLE materials ADD CONSTRAINT materials_year_check CHECK (year BETWEEN 2000 AND 2100);
ALTER TABLE materials ADD CONSTRAINT materials_quarter_check CHECK (quarter BETWEEN 1 AND 3);
CREATE INDEX IF NOT EXISTS materials_season_idx ON materials (year, quarter);

-- parsed_data / parsed_at / parsed_by / confirmed_at 在 0001 已存在，这里补充确认人
ALTER TABLE materials ADD COLUMN IF NOT EXISTS confirmed_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL;

-- ============================================================
-- 2. 拆分件触发器放宽：parsed 与 confirmed 的原文件都允许挂载拆分件
--    （重新解析已发布的原文件时也会更新拆分件）
-- ============================================================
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
  IF parent_row.parse_status NOT IN ('parsed', 'confirmed') THEN
    RAISE EXCEPTION '仅当原文件解析完成（parse_status = parsed 或 confirmed）后才能生成拆分件';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 3. topics：地区与首次出现季度（同一主题重新出现时更新 year/quarter，保留首次出现季度）
-- ============================================================
ALTER TABLE topics ADD COLUMN IF NOT EXISTS region TEXT NOT NULL DEFAULT 'unspecified';
ALTER TABLE topics ADD COLUMN IF NOT EXISTS first_seen_year INTEGER;
ALTER TABLE topics ADD COLUMN IF NOT EXISTS first_seen_quarter SMALLINT;

UPDATE topics
SET first_seen_year = COALESCE(first_seen_year, year),
    first_seen_quarter = COALESCE(first_seen_quarter, quarter)
WHERE first_seen_year IS NULL OR first_seen_quarter IS NULL;

ALTER TABLE topics ALTER COLUMN first_seen_year SET NOT NULL;
ALTER TABLE topics ALTER COLUMN first_seen_quarter SET NOT NULL;

ALTER TABLE topics ADD CONSTRAINT topics_region_check CHECK (region IN ('mainland', 'overseas', 'unspecified'));
ALTER TABLE topics ADD CONSTRAINT topics_first_seen_year_check CHECK (first_seen_year BETWEEN 2000 AND 2100);
ALTER TABLE topics ADD CONSTRAINT topics_first_seen_quarter_check CHECK (first_seen_quarter BETWEEN 1 AND 3);
