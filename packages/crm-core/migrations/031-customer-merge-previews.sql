-- A merge preview is an immutable authorized observation; it never changes a Party, Customer or reference.
CREATE TABLE `crm_customer_merge_previews` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `source_id` VARCHAR(36) NOT NULL,
  `target_id` VARCHAR(36) NOT NULL,
  `actor_id` VARCHAR(200) NOT NULL,
  `expires_at` DATETIME(3) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  INDEX `crm_merge_preview_actor` (`tenant_id`, `actor_id`, `id`),
  INDEX `crm_merge_preview_expiry` (`tenant_id`, `expires_at`, `id`),
  CONSTRAINT `crm_merge_preview_source_fk` FOREIGN KEY (`tenant_id`, `source_id`) REFERENCES `crm_customers` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_merge_preview_target_fk` FOREIGN KEY (`tenant_id`, `target_id`) REFERENCES `crm_customers` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_merge_preview_distinct` CHECK (`source_id` <> `target_id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
CREATE TABLE `crm_customer_merge_operations` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `operation_id` VARCHAR(36) NOT NULL,
  `preview_id` VARCHAR(36) NOT NULL,
  `actor_id` VARCHAR(200) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `operation_id`),
  CONSTRAINT `crm_merge_operation_preview_fk` FOREIGN KEY (`tenant_id`, `preview_id`) REFERENCES `crm_customer_merge_previews` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
