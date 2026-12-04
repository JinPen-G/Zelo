-- CRM-only immutable template publication and bounded authorization. No channel calls or consent changes.
CREATE TABLE `crm_outreach_templates` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `customer_id` VARCHAR(36) NOT NULL,
  `contact_id` VARCHAR(36) NULL,
  `point_id` VARCHAR(36) NOT NULL,
  `owner_id` VARCHAR(191) NOT NULL,
  `state` VARCHAR(24) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `definition_hash` CHAR(64) NOT NULL,
  `created_at` DATETIME(3) NOT NULL,
  `expires_at` DATETIME(3) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  INDEX `crm_outreach_template_relation` (`tenant_id`, `customer_id`, `owner_id`, `contact_id`, `created_at`, `id`),
  CONSTRAINT `crm_outreach_template_customer_fk` FOREIGN KEY (`tenant_id`, `customer_id`) REFERENCES `crm_customers` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_outreach_template_point_fk` FOREIGN KEY (`tenant_id`, `point_id`) REFERENCES `crm_contact_points` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_outreach_template_revision_valid` CHECK (`revision` BETWEEN 1 AND 9007199254740991),
  CONSTRAINT `crm_outreach_template_expiry_valid` CHECK (`expires_at` > `created_at`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_outreach_template_versions` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `authorization_id` VARCHAR(36) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `actor_id` VARCHAR(191) NOT NULL,
  `at` DATETIME(3) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `authorization_id`, `revision`),
  CONSTRAINT `crm_outreach_template_version_fk` FOREIGN KEY (`tenant_id`, `authorization_id`) REFERENCES `crm_outreach_templates` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_outreach_template_operations` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `operation_id` VARCHAR(36) NOT NULL,
  `authorization_id` VARCHAR(36) NOT NULL,
  `actor_id` VARCHAR(191) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `result` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `operation_id`),
  INDEX `crm_outreach_template_receipt_actor` (`tenant_id`, `actor_id`, `operation_id`),
  CONSTRAINT `crm_outreach_template_operation_fk` FOREIGN KEY (`tenant_id`, `authorization_id`) REFERENCES `crm_outreach_templates` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_outreach_template_uses` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `authorization_id` VARCHAR(36) NOT NULL,
  `source_key` CHAR(64) NOT NULL,
  `intent_id` VARCHAR(36) NOT NULL,
  `operation_id` VARCHAR(36) NOT NULL,
  `published_revision` BIGINT UNSIGNED NOT NULL,
  `definition_hash` CHAR(64) NOT NULL,
  `at` DATETIME(3) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `authorization_id`, `source_key`),
  UNIQUE INDEX `crm_outreach_template_use_intent` (`tenant_id`, `intent_id`),
  UNIQUE INDEX `crm_outreach_template_use_operation` (`tenant_id`, `operation_id`),
  CONSTRAINT `crm_outreach_template_use_grant_fk` FOREIGN KEY (`tenant_id`, `authorization_id`) REFERENCES `crm_outreach_templates` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_outreach_template_use_intent_fk` FOREIGN KEY (`tenant_id`, `intent_id`) REFERENCES `crm_outreach_intents` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
