-- Frozen preview rows remain immutable. Execution, fencing and controls belong only to the selected CRM Core.
ALTER TABLE `crm_import_batches` DROP CHECK `crm_import_state`;
ALTER TABLE `crm_import_batches` ADD CONSTRAINT `crm_import_state` CHECK (`state` IN ('draft', 'validated', 'running', 'completed', 'partial', 'stopped', 'reconciling'));
ALTER TABLE `crm_import_batches` MODIFY COLUMN `owner_id` VARCHAR(200) NOT NULL;
ALTER TABLE `crm_import_operations` MODIFY COLUMN `actor_id` VARCHAR(200) NOT NULL;
CREATE TABLE `crm_import_executions` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `batch_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `preview_id` VARCHAR(36) NOT NULL,
  `owner_id` VARCHAR(200) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `state` VARCHAR(16) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `batch_id`, `id`),
  UNIQUE INDEX `crm_import_execution_preview` (`tenant_id`, `batch_id`, `preview_id`),
  INDEX `crm_import_execution_scan` (`state`, `tenant_id`, `batch_id`, `id`),
  CONSTRAINT `crm_import_execution_revision` CHECK (`revision` >= 1 AND `revision` <= 9007199254740991),
  CONSTRAINT `crm_import_execution_state` CHECK (`state` IN ('active', 'stopped', 'complete')),
  CONSTRAINT `crm_import_execution_preview_fk` FOREIGN KEY (`tenant_id`, `batch_id`, `preview_id`) REFERENCES `crm_import_previews` (`tenant_id`, `batch_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
CREATE TABLE `crm_import_execution_rows` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `batch_id` VARCHAR(36) NOT NULL,
  `execution_id` VARCHAR(36) NOT NULL,
  `row_number` INT UNSIGNED NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `state` VARCHAR(24) NOT NULL,
  `claim_id` VARCHAR(36) NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `batch_id`, `execution_id`, `row_number`),
  INDEX `crm_import_execution_pending` (`tenant_id`, `batch_id`, `execution_id`, `state`, `row_number`),
  CONSTRAINT `crm_import_execution_row_revision` CHECK (`revision` >= 1 AND `revision` <= 9007199254740991),
  CONSTRAINT `crm_import_execution_row_state` CHECK (`state` IN ('pending', 'processing', 'committed', 'rejected', 'dependency_unmet', 'unknown', 'cancelled')),
  CONSTRAINT `crm_import_execution_row_parent_fk` FOREIGN KEY (`tenant_id`, `batch_id`, `execution_id`) REFERENCES `crm_import_executions` (`tenant_id`, `batch_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
CREATE TABLE `crm_import_execution_controls` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `batch_id` VARCHAR(36) NOT NULL,
  `execution_id` VARCHAR(36) NOT NULL,
  `operation_id` VARCHAR(36) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `operation_id`),
  CONSTRAINT `crm_import_execution_control_parent_fk` FOREIGN KEY (`tenant_id`, `batch_id`, `execution_id`) REFERENCES `crm_import_executions` (`tenant_id`, `batch_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
CREATE TABLE `crm_import_row_attempts` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `batch_id` VARCHAR(36) NOT NULL,
  `execution_id` VARCHAR(36) NOT NULL,
  `row_number` INT UNSIGNED NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `state` VARCHAR(24) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  CONSTRAINT `crm_import_attempt_state` CHECK (`state` IN ('claimed', 'committed', 'not_committed')),
  CONSTRAINT `crm_import_attempt_row_fk` FOREIGN KEY (`tenant_id`, `batch_id`, `execution_id`, `row_number`) REFERENCES `crm_import_execution_rows` (`tenant_id`, `batch_id`, `execution_id`, `row_number`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
