-- CRM retains its bounded template mapping and business deduplication evidence; rules, versions and jobs stay in the public automation ledger.
CREATE TABLE `crm_first_followup_rules` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `owner_id` VARCHAR(191) NOT NULL,
  `rule_id` VARCHAR(41) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `owner_id`),
  UNIQUE INDEX `crm_first_followup_rule_id` (`tenant_id`, `rule_id`),
  CONSTRAINT `crm_first_followup_rule_revision` CHECK (`revision` >= 1 AND `revision` <= 9007199254740991)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_automation_operations` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `operation_id` VARCHAR(36) NOT NULL,
  `actor_id` VARCHAR(191) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `result` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `operation_id`),
  INDEX `crm_automation_actor_operations` (`tenant_id`, `actor_id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_first_followup_effects` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `customer_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `owner_id` VARCHAR(191) NOT NULL,
  `event_id` VARCHAR(128) NOT NULL,
  `action_key` VARCHAR(191) NOT NULL,
  `operation_id` VARCHAR(36) NOT NULL,
  `state` VARCHAR(24) NOT NULL,
  `task_id` VARCHAR(36) NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `customer_id`),
  UNIQUE INDEX `crm_first_followup_effect_id` (`tenant_id`, `id`),
  UNIQUE INDEX `crm_first_followup_action_key` (`tenant_id`, `action_key`),
  UNIQUE INDEX `crm_first_followup_operation` (`tenant_id`, `operation_id`),
  CONSTRAINT `crm_first_followup_effect_state` CHECK (`state` IN ('task_created','existing_task','existing_activity')),
  CONSTRAINT `crm_first_followup_effect_task` CHECK ((`state` = 'task_created' AND `task_id` IS NOT NULL) OR (`state` <> 'task_created' AND `task_id` IS NULL)),
  CONSTRAINT `crm_first_followup_customer_fk` FOREIGN KEY (`tenant_id`, `customer_id`) REFERENCES `crm_customers` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_first_followup_task_fk` FOREIGN KEY (`tenant_id`, `task_id`) REFERENCES `crm_customer_tasks` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
