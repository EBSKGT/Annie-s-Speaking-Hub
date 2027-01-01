-- 0007: 昵称登录查询索引（兼容迁移：只新增索引，不改动已有表结构与数据）

CREATE INDEX IF NOT EXISTS profiles_display_name_lookup_idx
  ON profiles (lower(btrim(display_name)));
