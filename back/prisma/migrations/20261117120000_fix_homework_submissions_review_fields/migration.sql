-- 补齐 homework_submissions 缺失的批改字段
--
-- 背景：
--   0_init 建表时遗漏了 score / review_comment / reviewed_by / reviewed_at 四列。
--   这四列在 Prisma schema 中存在，但从未通过任何迁移创建，
--   属于早期用 prisma db push 直接改库、未生成迁移造成的历史遗留。
--   按迁移部署的数据库因此缺少这些列，查询作业列表时报：
--     The column `class_manage_db.homework_submissions.score` does not exist
--   影响作业列表、作业详情、提交批改相关接口。
--
-- 安全性：
--   MySQL 8.0 不支持 ADD COLUMN IF NOT EXISTS，直接 ADD COLUMN 若列已存在
--   会使整个迁移失败并阻断容器启动。因此这里先查 information_schema，
--   仅在缺列时执行 ALTER，可重复执行且不依赖数据库当前状态。
--
-- 关于外键：
--   schema 中 homework_submissions.reviewed_by 只声明为普通字段，
--   没有 @relation，因此按 schema 不应建立外键。
--   本脚本只补列与索引，不添加外键，保证与 schema 定义完全一致。

SET @db := DATABASE();

-- score：成绩，用字符串以兼容「A+」「95」等非纯数字形式
SET @sql := IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'homework_submissions' AND COLUMN_NAME = 'score') = 0,
  'ALTER TABLE `homework_submissions` ADD COLUMN `score` VARCHAR(20) NULL',
  'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- review_comment：批改评语
SET @sql := IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'homework_submissions' AND COLUMN_NAME = 'review_comment') = 0,
  'ALTER TABLE `homework_submissions` ADD COLUMN `review_comment` TEXT NULL',
  'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- reviewed_by：批改人（教师 / 班委），schema 中未声明 relation，故不加外键
SET @sql := IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'homework_submissions' AND COLUMN_NAME = 'reviewed_by') = 0,
  'ALTER TABLE `homework_submissions` ADD COLUMN `reviewed_by` CHAR(36) NULL',
  'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- reviewed_at：批改时间
SET @sql := IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'homework_submissions' AND COLUMN_NAME = 'reviewed_at') = 0,
  'ALTER TABLE `homework_submissions` ADD COLUMN `reviewed_at` DATETIME(3) NULL',
  'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 说明：schema 中未为 reviewed_by 声明索引或外键，
--       故此处只补列，不额外创建索引/外键，
--       以保证数据库结构与 schema 定义逐项一致。