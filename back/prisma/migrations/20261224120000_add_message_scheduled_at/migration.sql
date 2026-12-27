-- 新增 messages.scheduled_at：定时通知的计划发布时间（可空；回滚：ALTER TABLE messages DROP COLUMN scheduled_at）
-- 沿用仓库内幂等迁移写法：先查 information_schema，缺列才 ALTER，避免库中已存在该列时迁移失败
SET @db := DATABASE();

SET @sql := IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'messages' AND COLUMN_NAME = 'scheduled_at') = 0,
  'ALTER TABLE `messages` ADD COLUMN `scheduled_at` DATETIME(3) NULL',
  'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
