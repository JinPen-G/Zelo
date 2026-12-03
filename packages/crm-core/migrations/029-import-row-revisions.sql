-- Revisions are append-only and retain the original preview row and domain operation identity.
CREATE TABLE `crm_import_row_revisions` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `batch_id` VARCHAR(36) NOT NULL,
  `preview_id` VARCHAR(36) NOT NULL,
  `row_number` INT UNSIGNED NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `parent_id` VARCHAR(36) NULL,
  `root_operation_id` VARCHAR(36) NOT NULL,
  `domain_operation_id` VARCHAR(36) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `batch_id`, `preview_id`, `row_number`, `id`),
  UNIQUE INDEX `crm_import_row_revision_number` (`tenant_id`, `batch_id`, `preview_id`, `row_number`, `revision`),
  UNIQUE INDEX `crm_import_row_revision_operation` (`tenant_id`, `domain_operation_id`),
  UNIQUE INDEX `crm_import_row_revision_command` (`tenant_id`, `id`),
  CONSTRAINT `crm_import_row_revision_valid` CHECK (`revision` >= 1 AND `revision` <= 9007199254740991),
  CONSTRAINT `crm_import_row_revision_root_fk` FOREIGN KEY (`tenant_id`, `batch_id`, `preview_id`, `row_number`) REFERENCES `crm_import_rows` (`tenant_id`, `batch_id`, `preview_id`, `row_number`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_import_row_revision_parent_fk` FOREIGN KEY (`tenant_id`, `batch_id`, `preview_id`, `row_number`, `parent_id`) REFERENCES `crm_import_row_revisions` (`tenant_id`, `batch_id`, `preview_id`, `row_number`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
