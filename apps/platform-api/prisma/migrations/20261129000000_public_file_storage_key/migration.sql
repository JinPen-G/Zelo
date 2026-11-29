-- 原上传定位最多380字符，冻结目标追加112字符；与原上传会话采用同一500字符容量。
-- 只扩宽文件事实列，保留原对象键、内容摘要、状态和原迁移账。
ALTER TABLE `FileAsset` MODIFY COLUMN `storageKey` VARCHAR(500) NOT NULL;
