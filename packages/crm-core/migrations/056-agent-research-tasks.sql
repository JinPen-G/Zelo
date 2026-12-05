-- CRM keeps only the original public Task/Run references; no copied runtime state or model ledger.
CREATE TABLE `crm_agent_research_tasks` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `goal_id` VARCHAR(36) NOT NULL,
  `goal_revision` BIGINT UNSIGNED NOT NULL,
  `plan_version` BIGINT UNSIGNED NOT NULL,
  `owner_id` VARCHAR(191) NOT NULL,
  `creation_key` VARCHAR(128) NOT NULL,
  `input_ref` VARCHAR(191) NOT NULL,
  `input_hash` CHAR(64) NOT NULL,
  `scope_id` VARCHAR(36) NOT NULL,
  `task_id` VARCHAR(36) NOT NULL,
  `run_id` VARCHAR(36) NOT NULL,
  `created_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`tenant_id`, `goal_id`, `goal_revision`),
  UNIQUE KEY `crm_agent_research_task_original` (`tenant_id`, `creation_key`),
  UNIQUE KEY `crm_agent_research_task_id` (`tenant_id`, `task_id`),
  CONSTRAINT `crm_agent_research_goal_version_fk` FOREIGN KEY (`tenant_id`, `goal_id`, `goal_revision`) REFERENCES `crm_agent_goal_versions` (`tenant_id`, `goal_id`, `revision`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_agent_research_revision_check` CHECK (`goal_revision`>0 AND `goal_revision`<=4294967295 AND `plan_version`>0 AND `plan_version`<=4294967295)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
