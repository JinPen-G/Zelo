-- 公共规则只保存CRM委托映射；原run、意图、派发和公开规则身份不迁移或改写。
ALTER TABLE `crm_outreach_runs`
  ADD COLUMN `production_key` VARCHAR(64) COLLATE utf8mb4_bin NULL,
  ADD UNIQUE INDEX `crm_outreach_run_production` (`tenant_id`, `production_key`);

CREATE TABLE `crm_outreach_rule_requests` (
  `tenant_id` VARCHAR(36) COLLATE utf8mb4_bin NOT NULL,
  `rule_id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
  `owner_id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
  `customer_id` VARCHAR(36) COLLATE utf8mb4_bin NOT NULL,
  `contact_id` VARCHAR(36) COLLATE utf8mb4_bin NULL,
  `authorization_id` VARCHAR(36) COLLATE utf8mb4_bin NOT NULL,
  `production_key` VARCHAR(64) COLLATE utf8mb4_bin NOT NULL,
  `revision` INTEGER NOT NULL,
  `enabled` BOOLEAN NOT NULL,
  `published_version` INTEGER NOT NULL,
  `published_hash` VARCHAR(64) COLLATE utf8mb4_bin NOT NULL,
  `created_at` DATETIME(3) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `rule_id`),
  UNIQUE INDEX `crm_outreach_rule_production` (`tenant_id`, `production_key`),
  INDEX `crm_outreach_rule_owner` (`tenant_id`, `owner_id`, `customer_id`, `created_at`, `rule_id`),
  CONSTRAINT `crm_outreach_rule_customer` FOREIGN KEY (`tenant_id`, `customer_id`) REFERENCES `crm_customers` (`tenant_id`, `id`),
  CONSTRAINT `crm_outreach_rule_authorization` FOREIGN KEY (`tenant_id`, `authorization_id`) REFERENCES `crm_outreach_templates` (`tenant_id`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_outreach_rule_operations` (
  `tenant_id` VARCHAR(36) COLLATE utf8mb4_bin NOT NULL,
  `operation_id` VARCHAR(36) COLLATE utf8mb4_bin NOT NULL,
  `rule_id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
  `actor_id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
  `fingerprint` VARCHAR(64) COLLATE utf8mb4_bin NOT NULL,
  `result` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `operation_id`),
  CONSTRAINT `crm_outreach_rule_operation` FOREIGN KEY (`tenant_id`, `rule_id`) REFERENCES `crm_outreach_rule_requests` (`tenant_id`, `rule_id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
