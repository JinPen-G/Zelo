-- Export jobs freeze only authorized query/field/reference evidence, never browser credentials or signed URLs.
CREATE TABLE `crm_export_jobs` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `owner_id` VARCHAR(191) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `state` VARCHAR(20) NOT NULL,
  `expires_at` DATETIME(3) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  INDEX `crm_export_owner` (`tenant_id`, `owner_id`, `id`),
  INDEX `crm_export_state` (`tenant_id`, `state`, `expires_at`),
  CONSTRAINT `crm_export_revision` CHECK (`revision` >= 1 AND `revision` <= 9007199254740991),
  CONSTRAINT `crm_export_state_valid` CHECK (`state` IN ('prepared', 'generating', 'unknown', 'ready', 'cancelled'))
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
CREATE TABLE `crm_export_operations` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `operation_id` VARCHAR(36) NOT NULL,
  `job_id` VARCHAR(36) NOT NULL,
  `actor_id` VARCHAR(191) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `operation_id`),
  CONSTRAINT `crm_export_operation_job_fk` FOREIGN KEY (`tenant_id`, `job_id`) REFERENCES `crm_export_jobs` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
