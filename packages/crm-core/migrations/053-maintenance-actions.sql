-- Immutable links from maintenance triggers to original CRM task/run receipts.
-- No second queue, lease, approval, dispatch or provider-result ledger.
CREATE TABLE `crm_maintenance_effects` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `trigger_id` VARCHAR(36) NOT NULL,
  `recipe_id` VARCHAR(36) NOT NULL,
  `version` BIGINT UNSIGNED NOT NULL,
  `owner_id` VARCHAR(191) NOT NULL,
  `customer_id` VARCHAR(36) NOT NULL,
  `evaluation_id` VARCHAR(36) NOT NULL,
  `operation_id` VARCHAR(36) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `kind` VARCHAR(20) NOT NULL,
  `state` VARCHAR(30) NOT NULL,
  `task_id` VARCHAR(36) NULL,
  `run_id` VARCHAR(36) NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  UNIQUE KEY `crm_maintenance_effect_trigger` (`tenant_id`, `trigger_id`),
  UNIQUE KEY `crm_maintenance_effect_operation` (`tenant_id`, `operation_id`),
  INDEX `crm_maintenance_effect_customer` (`tenant_id`, `customer_id`, `owner_id`),
  CONSTRAINT `crm_maintenance_effect_trigger_fk` FOREIGN KEY (`tenant_id`, `trigger_id`) REFERENCES `crm_maintenance_triggers` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_maintenance_effect_evaluation_fk` FOREIGN KEY (`tenant_id`, `evaluation_id`) REFERENCES `crm_maintenance_evaluations` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_maintenance_effect_task_fk` FOREIGN KEY (`tenant_id`, `task_id`) REFERENCES `crm_customer_tasks` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_maintenance_effect_run_fk` FOREIGN KEY (`tenant_id`, `run_id`) REFERENCES `crm_outreach_runs` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_maintenance_effect_kind_check` CHECK (`kind` IN ('task','outreach')),
  CONSTRAINT `crm_maintenance_effect_result_check` CHECK (
    (`state`='task_created' AND `kind`='task' AND `task_id` IS NOT NULL AND `run_id` IS NULL)
    OR (`state`='outreach_scheduled' AND `kind`='outreach' AND `task_id` IS NULL AND `run_id` IS NOT NULL)
    OR (`state`='suppressed' AND `task_id` IS NULL AND `run_id` IS NULL)
  )
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
