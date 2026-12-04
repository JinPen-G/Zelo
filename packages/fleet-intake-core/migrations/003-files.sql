-- 文件正文及上传会话由底座持有；本表只持不可变的租户/案件/用途/版本与冻结关联。
CREATE TABLE `core_fleet_intake_files` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `file_asset_id` VARCHAR(37) NOT NULL,
  `scope_kind` VARCHAR(32) NOT NULL,
  `scope_id` VARCHAR(80) NOT NULL,
  `business_version` BIGINT UNSIGNED NOT NULL,
  `content_hash` CHAR(64) NOT NULL,
  `actor_id` VARCHAR(96) NOT NULL,
  `attached_at` VARCHAR(32) NOT NULL,
  PRIMARY KEY (`tenant_id`, `file_asset_id`),
  INDEX `fleet_file_scope` (`tenant_id`, `scope_kind`, `scope_id`),
  CONSTRAINT `fleet_file_version` CHECK (`business_version` BETWEEN 0 AND 9007199254740991),
  CONSTRAINT `fleet_file_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `core_fleet_intake_settings` (`tenant_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
