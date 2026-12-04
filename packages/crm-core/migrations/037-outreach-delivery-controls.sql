-- CRM-only shared contact limits, immutable dispatch fence and original transport facts.
CREATE TABLE `crm_outreach_controls` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`),
  CONSTRAINT `crm_outreach_controls_settings_fk` FOREIGN KEY (`tenant_id`) REFERENCES `crm_settings` (`tenant_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_outreach_controls_revision_valid` CHECK (`revision` BETWEEN 1 AND 9007199254740991)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_outreach_control_versions` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `actor_id` VARCHAR(191) NOT NULL,
  `at` DATETIME(3) NOT NULL,
  `reason` VARCHAR(240) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `revision`),
  CONSTRAINT `crm_outreach_control_version_fk` FOREIGN KEY (`tenant_id`) REFERENCES `crm_outreach_controls` (`tenant_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_outreach_control_operations` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `operation_id` VARCHAR(36) NOT NULL,
  `actor_id` VARCHAR(191) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `result` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `operation_id`),
  CONSTRAINT `crm_outreach_control_operation_fk` FOREIGN KEY (`tenant_id`) REFERENCES `crm_outreach_controls` (`tenant_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_outreach_deliveries` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `intent_id` VARCHAR(36) NOT NULL,
  `customer_id` VARCHAR(36) NOT NULL,
  `contact_id` VARCHAR(36) NULL,
  `owner_id` VARCHAR(191) NOT NULL,
  `operation_id` VARCHAR(36) NOT NULL,
  `dispatch_key` CHAR(64) NOT NULL,
  `destination_key` CHAR(64) NOT NULL,
  `purpose` VARCHAR(32) NOT NULL,
  `content_hash` CHAR(64) NOT NULL,
  `state` VARCHAR(24) NOT NULL,
  `fenced_at` DATETIME(3) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `intent_id`),
  UNIQUE INDEX `crm_outreach_single_dispatch` (`tenant_id`, `dispatch_key`),
  UNIQUE INDEX `crm_outreach_dispatch_operation` (`tenant_id`, `operation_id`),
  INDEX `crm_outreach_contact_frequency` (`tenant_id`, `destination_key`, `purpose`, `fenced_at`),
  INDEX `crm_outreach_tenant_frequency` (`tenant_id`, `fenced_at`, `state`),
  CONSTRAINT `crm_outreach_delivery_intent_fk` FOREIGN KEY (`tenant_id`, `intent_id`) REFERENCES `crm_outreach_intents` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_outreach_delivery_state_valid` CHECK (`state` IN ('dispatch_fenced','accepted','not_accepted','unknown'))
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_outreach_delivery_operations` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `operation_id` VARCHAR(36) NOT NULL,
  `intent_id` VARCHAR(36) NOT NULL,
  `actor_id` VARCHAR(191) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `reason` VARCHAR(240) NOT NULL,
  `result` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `operation_id`),
  CONSTRAINT `crm_outreach_delivery_operation_fk` FOREIGN KEY (`tenant_id`, `intent_id`) REFERENCES `crm_outreach_deliveries` (`tenant_id`, `intent_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
