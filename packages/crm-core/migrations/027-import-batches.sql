-- Import preparation preserves frozen sources and immutable preview rows; it does not execute domain writes.
CREATE TABLE `crm_import_batches` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `owner_id` VARCHAR(191) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `state` VARCHAR(16) NOT NULL,
  `created_at` DATETIME(3) NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  INDEX `crm_import_owner` (`tenant_id`, `owner_id`, `id`),
  CONSTRAINT `crm_import_revision` CHECK (`revision` >= 1 AND `revision` <= 9007199254740991),
  CONSTRAINT `crm_import_state` CHECK (`state` IN ('draft', 'validated')),
  CONSTRAINT `crm_import_settings_fk` FOREIGN KEY (`tenant_id`) REFERENCES `crm_settings` (`tenant_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
CREATE TABLE `crm_import_sources` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `batch_id` VARCHAR(36) NOT NULL,
  `file_asset_id` VARCHAR(37) NOT NULL,
  `content_hash` CHAR(64) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `batch_id`, `file_asset_id`),
  CONSTRAINT `crm_import_source_batch_fk` FOREIGN KEY (`tenant_id`, `batch_id`) REFERENCES `crm_import_batches` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
CREATE TABLE `crm_import_previews` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `batch_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `file_asset_id` VARCHAR(37) NOT NULL,
  `content_hash` CHAR(64) NOT NULL,
  `row_count` INT UNSIGNED NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `batch_id`, `id`),
  CONSTRAINT `crm_import_preview_rows` CHECK (`row_count` >= 1 AND `row_count` <= 500),
  CONSTRAINT `crm_import_preview_source_fk` FOREIGN KEY (`tenant_id`, `batch_id`, `file_asset_id`) REFERENCES `crm_import_sources` (`tenant_id`, `batch_id`, `file_asset_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
CREATE TABLE `crm_import_rows` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `batch_id` VARCHAR(36) NOT NULL,
  `preview_id` VARCHAR(36) NOT NULL,
  `row_number` INT UNSIGNED NOT NULL,
  `row_key` VARCHAR(80) NULL,
  `operation_id` VARCHAR(36) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `record_type` VARCHAR(16) NOT NULL,
  `state` VARCHAR(24) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `batch_id`, `preview_id`, `row_number`),
  INDEX `crm_import_row_key` (`tenant_id`, `batch_id`, `preview_id`, `row_key`),
  CONSTRAINT `crm_import_row_number` CHECK (`row_number` >= 1 AND `row_number` <= 500),
  CONSTRAINT `crm_import_row_state` CHECK (`state` IN ('pending', 'processing', 'committed', 'rejected', 'dependency_unmet', 'unknown', 'cancelled')),
  CONSTRAINT `crm_import_row_type` CHECK (`record_type` IN ('lead', 'customer', 'contact', 'invalid')),
  CONSTRAINT `crm_import_row_preview_fk` FOREIGN KEY (`tenant_id`, `batch_id`, `preview_id`) REFERENCES `crm_import_previews` (`tenant_id`, `batch_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
CREATE TABLE `crm_import_operations` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `operation_id` VARCHAR(36) NOT NULL,
  `batch_id` VARCHAR(36) NOT NULL,
  `actor_id` VARCHAR(191) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `operation_id`),
  CONSTRAINT `crm_import_operation_batch_fk` FOREIGN KEY (`tenant_id`, `batch_id`) REFERENCES `crm_import_batches` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
