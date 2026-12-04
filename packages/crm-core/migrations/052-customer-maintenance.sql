-- CRM controlled maintenance recipes and immutable trigger/date evidence.
-- Public automation keeps scheduling, leases, dispatch fencing and execution results.
CREATE TABLE `crm_maintenance_recipes` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `owner_id` VARCHAR(191) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `state` VARCHAR(20) NOT NULL,
  `created_at` DATETIME(3) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  INDEX `crm_maintenance_owner` (`tenant_id`, `owner_id`, `created_at`, `id`),
  CONSTRAINT `crm_maintenance_settings_fk` FOREIGN KEY (`tenant_id`) REFERENCES `crm_settings` (`tenant_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_maintenance_recipe_versions` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `recipe_id` VARCHAR(36) NOT NULL,
  `version` BIGINT UNSIGNED NOT NULL,
  `rule_id` VARCHAR(191) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `recipe_id`, `version`),
  UNIQUE KEY `crm_maintenance_rule_version` (`tenant_id`, `rule_id`, `version`),
  CONSTRAINT `crm_maintenance_version_parent_fk` FOREIGN KEY (`tenant_id`, `recipe_id`) REFERENCES `crm_maintenance_recipes` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_maintenance_operations` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `operation_id` VARCHAR(36) NOT NULL,
  `recipe_id` VARCHAR(36) NOT NULL,
  `actor_id` VARCHAR(191) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `result` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `operation_id`),
  CONSTRAINT `crm_maintenance_operation_parent_fk` FOREIGN KEY (`tenant_id`, `recipe_id`) REFERENCES `crm_maintenance_recipes` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_maintenance_evaluations` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `recipe_id` VARCHAR(36) NOT NULL,
  `version` BIGINT UNSIGNED NOT NULL,
  `owner_id` VARCHAR(191) NOT NULL,
  `action_key` VARCHAR(191) NOT NULL,
  `execution_id` VARCHAR(191) NOT NULL,
  `event_id` VARCHAR(128) NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  UNIQUE KEY `crm_maintenance_evaluation_action` (`tenant_id`, `action_key`),
  INDEX `crm_maintenance_evaluation_execution` (`tenant_id`, `execution_id`),
  INDEX `crm_maintenance_evaluation_event` (`tenant_id`, `event_id`),
  CONSTRAINT `crm_maintenance_evaluation_version_fk` FOREIGN KEY (`tenant_id`, `recipe_id`, `version`) REFERENCES `crm_maintenance_recipe_versions` (`tenant_id`, `recipe_id`, `version`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_maintenance_triggers` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `recipe_id` VARCHAR(36) NOT NULL,
  `version` BIGINT UNSIGNED NOT NULL,
  `owner_id` VARCHAR(191) NOT NULL,
  `customer_id` VARCHAR(36) NOT NULL,
  `basis_hash` CHAR(64) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `state` VARCHAR(20) NOT NULL,
  `entered_at` DATETIME(3) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  UNIQUE KEY `crm_maintenance_trigger_basis` (`tenant_id`, `recipe_id`, `version`, `customer_id`, `basis_hash`),
  INDEX `crm_maintenance_trigger_customer` (`tenant_id`, `customer_id`, `owner_id`, `state`),
  CONSTRAINT `crm_maintenance_trigger_version_fk` FOREIGN KEY (`tenant_id`, `recipe_id`, `version`) REFERENCES `crm_maintenance_recipe_versions` (`tenant_id`, `recipe_id`, `version`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_maintenance_trigger_customer_fk` FOREIGN KEY (`tenant_id`, `customer_id`) REFERENCES `crm_customers` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_maintenance_due_dates` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `customer_id` VARCHAR(36) NOT NULL,
  `owner_id` VARCHAR(191) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `revoked` BOOLEAN NOT NULL,
  `expires_at` DATETIME(3) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  INDEX `crm_maintenance_date_customer` (`tenant_id`, `customer_id`, `owner_id`, `expires_at`, `id`),
  CONSTRAINT `crm_maintenance_date_customer_fk` FOREIGN KEY (`tenant_id`, `customer_id`) REFERENCES `crm_customers` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_maintenance_due_date_versions` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `due_date_id` VARCHAR(36) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `due_date_id`, `revision`),
  CONSTRAINT `crm_maintenance_date_version_fk` FOREIGN KEY (`tenant_id`, `due_date_id`) REFERENCES `crm_maintenance_due_dates` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_maintenance_due_date_operations` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `operation_id` VARCHAR(36) NOT NULL,
  `due_date_id` VARCHAR(36) NOT NULL,
  `customer_id` VARCHAR(36) NOT NULL,
  `actor_id` VARCHAR(191) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `result` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `operation_id`),
  CONSTRAINT `crm_maintenance_date_operation_fk` FOREIGN KEY (`tenant_id`, `due_date_id`) REFERENCES `crm_maintenance_due_dates` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_maintenance_date_operation_customer_fk` FOREIGN KEY (`tenant_id`, `customer_id`) REFERENCES `crm_customers` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
