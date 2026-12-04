-- CRM-only bounded outreach delegation and original step references. No Auth sessions or provider calls.
CREATE TABLE `crm_outreach_runs` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `customer_id` VARCHAR(36) NOT NULL,
  `contact_id` VARCHAR(36) NULL,
  `authorization_id` VARCHAR(36) NOT NULL,
  `owner_id` VARCHAR(191) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `state` VARCHAR(24) NOT NULL,
  `created_at` DATETIME(3) NOT NULL,
  `next_at` DATETIME(3) NULL,
  `expires_at` DATETIME(3) NOT NULL,
  `lease_token` VARCHAR(36) NULL,
  `lease_until` DATETIME(3) NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  INDEX `crm_outreach_run_due` (`state`, `next_at`, `lease_until`, `tenant_id`, `id`),
  INDEX `crm_outreach_run_relation` (`tenant_id`, `customer_id`, `owner_id`, `contact_id`, `created_at`, `id`),
  INDEX `crm_outreach_run_authorization` (`tenant_id`, `authorization_id`, `state`),
  CONSTRAINT `crm_outreach_run_template_fk` FOREIGN KEY (`tenant_id`, `authorization_id`) REFERENCES `crm_outreach_templates` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_outreach_run_revision_valid` CHECK (`revision` BETWEEN 1 AND 9007199254740991),
  CONSTRAINT `crm_outreach_run_lease_valid` CHECK ((`lease_token` IS NULL) = (`lease_until` IS NULL))
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_outreach_run_steps` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `run_id` VARCHAR(36) NOT NULL,
  `sequence` INT UNSIGNED NOT NULL,
  `intent_id` VARCHAR(36) NOT NULL,
  `prepare_operation_id` VARCHAR(36) NOT NULL,
  `dispatch_operation_id` VARCHAR(36) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `run_id`, `sequence`),
  UNIQUE KEY `crm_outreach_run_intent` (`tenant_id`, `intent_id`),
  UNIQUE KEY `crm_outreach_run_prepare` (`tenant_id`, `prepare_operation_id`),
  UNIQUE KEY `crm_outreach_run_dispatch` (`tenant_id`, `dispatch_operation_id`),
  CONSTRAINT `crm_outreach_run_step_fk` FOREIGN KEY (`tenant_id`, `run_id`) REFERENCES `crm_outreach_runs` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_outreach_run_step_intent_fk` FOREIGN KEY (`tenant_id`, `intent_id`) REFERENCES `crm_outreach_intents` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_outreach_run_sequence_valid` CHECK (`sequence` BETWEEN 1 AND 20)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_outreach_run_versions` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `run_id` VARCHAR(36) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `actor_id` VARCHAR(191) NOT NULL,
  `executor` VARCHAR(24) NOT NULL,
  `at` DATETIME(3) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `run_id`, `revision`),
  CONSTRAINT `crm_outreach_run_version_fk` FOREIGN KEY (`tenant_id`, `run_id`) REFERENCES `crm_outreach_runs` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_outreach_run_operations` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `operation_id` VARCHAR(36) NOT NULL,
  `run_id` VARCHAR(36) NOT NULL,
  `actor_id` VARCHAR(191) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `reason` VARCHAR(240) NOT NULL,
  `result` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `operation_id`),
  CONSTRAINT `crm_outreach_run_operation_fk` FOREIGN KEY (`tenant_id`, `run_id`) REFERENCES `crm_outreach_runs` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
