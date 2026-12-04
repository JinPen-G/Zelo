-- CRM control receipts retain original public execution keys; cancellation and reconciliation stay in the public queue.
CREATE TABLE `crm_automation_execution_operations` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `operation_id` VARCHAR(36) NOT NULL,
  `actor_id` VARCHAR(191) NOT NULL,
  `execution_id` VARCHAR(41) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `result` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `operation_id`),
  INDEX `crm_automation_execution_actor` (`tenant_id`, `actor_id`, `operation_id`),
  INDEX `crm_automation_execution_receipts` (`tenant_id`, `execution_id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
