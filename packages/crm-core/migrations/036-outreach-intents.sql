-- CRM-only fixed outreach content and per-message review. No channel dispatch or consent updates.
CREATE TABLE `crm_outreach_intents` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `customer_id` VARCHAR(36) NOT NULL,
  `contact_id` VARCHAR(36) NULL,
  `point_id` VARCHAR(36) NOT NULL,
  `owner_id` VARCHAR(191) NOT NULL,
  `source_key` VARCHAR(64) NOT NULL,
  `content_hash` CHAR(64) NOT NULL,
  `state` VARCHAR(24) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `created_at` DATETIME(3) NOT NULL,
  `expires_at` DATETIME(3) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  UNIQUE INDEX `crm_outreach_original_source` (`tenant_id`, `source_key`),
  INDEX `crm_outreach_relation_list` (`tenant_id`, `customer_id`, `owner_id`, `contact_id`, `created_at`, `id`),
  INDEX `crm_outreach_pending` (`tenant_id`, `customer_id`, `state`, `id`),
  CONSTRAINT `crm_outreach_customer_fk` FOREIGN KEY (`tenant_id`, `customer_id`) REFERENCES `crm_customers` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_outreach_point_fk` FOREIGN KEY (`tenant_id`, `point_id`) REFERENCES `crm_contact_points` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_outreach_revision_valid` CHECK (`revision` BETWEEN 1 AND 9007199254740991)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_outreach_versions` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `intent_id` VARCHAR(36) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `actor_id` VARCHAR(191) NOT NULL,
  `at` DATETIME(3) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `intent_id`, `revision`),
  CONSTRAINT `crm_outreach_version_fk` FOREIGN KEY (`tenant_id`, `intent_id`) REFERENCES `crm_outreach_intents` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_outreach_operations` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `operation_id` VARCHAR(36) NOT NULL,
  `intent_id` VARCHAR(36) NOT NULL,
  `actor_id` VARCHAR(191) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `result` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `operation_id`),
  INDEX `crm_outreach_receipt_actor` (`tenant_id`, `actor_id`, `operation_id`),
  INDEX `crm_outreach_receipt_intent` (`tenant_id`, `intent_id`),
  CONSTRAINT `crm_outreach_operation_fk` FOREIGN KEY (`tenant_id`, `intent_id`) REFERENCES `crm_outreach_intents` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
