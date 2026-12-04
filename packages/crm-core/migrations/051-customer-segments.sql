-- CRM criteria, immutable publication, membership and original evaluation evidence only.
-- Scheduling, leases and execution results remain in the public automation ledger.
CREATE TABLE `crm_customer_segments` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `owner_id` VARCHAR(191) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `state` VARCHAR(20) NOT NULL,
  `created_at` DATETIME(3) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  INDEX `crm_segment_owner` (`tenant_id`, `owner_id`, `created_at`, `id`),
  CONSTRAINT `crm_segment_settings_fk` FOREIGN KEY (`tenant_id`) REFERENCES `crm_settings` (`tenant_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_segment_revision_valid` CHECK (`revision` BETWEEN 1 AND 9007199254740991)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_customer_segment_versions` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `segment_id` VARCHAR(36) NOT NULL,
  `version` BIGINT UNSIGNED NOT NULL,
  `rule_id` VARCHAR(191) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `segment_id`, `version`),
  UNIQUE KEY `crm_segment_rule` (`tenant_id`, `rule_id`, `version`),
  CONSTRAINT `crm_segment_version_parent_fk` FOREIGN KEY (`tenant_id`, `segment_id`) REFERENCES `crm_customer_segments` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_customer_segment_evaluations` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `segment_id` VARCHAR(36) NOT NULL,
  `version` BIGINT UNSIGNED NOT NULL,
  `owner_id` VARCHAR(191) NOT NULL,
  `action_key` VARCHAR(191) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  UNIQUE KEY `crm_segment_evaluation_action` (`tenant_id`, `action_key`),
  CONSTRAINT `crm_segment_evaluation_version_fk` FOREIGN KEY (`tenant_id`, `segment_id`, `version`) REFERENCES `crm_customer_segment_versions` (`tenant_id`, `segment_id`, `version`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_customer_segment_members` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `segment_id` VARCHAR(36) NOT NULL,
  `version` BIGINT UNSIGNED NOT NULL,
  `customer_id` VARCHAR(36) NOT NULL,
  `evaluation_id` VARCHAR(36) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `state` VARCHAR(20) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  UNIQUE KEY `crm_segment_member_once` (`tenant_id`, `segment_id`, `version`, `customer_id`),
  CONSTRAINT `crm_segment_member_version_fk` FOREIGN KEY (`tenant_id`, `segment_id`, `version`) REFERENCES `crm_customer_segment_versions` (`tenant_id`, `segment_id`, `version`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_segment_member_customer_fk` FOREIGN KEY (`tenant_id`, `customer_id`) REFERENCES `crm_customers` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_segment_member_evaluation_fk` FOREIGN KEY (`tenant_id`, `evaluation_id`) REFERENCES `crm_customer_segment_evaluations` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_segment_member_revision_valid` CHECK (`revision` BETWEEN 1 AND 9007199254740991)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_customer_segment_operations` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `operation_id` VARCHAR(36) NOT NULL,
  `segment_id` VARCHAR(36) NOT NULL,
  `actor_id` VARCHAR(191) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `result` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `operation_id`),
  CONSTRAINT `crm_segment_operation_parent_fk` FOREIGN KEY (`tenant_id`, `segment_id`) REFERENCES `crm_customer_segments` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
