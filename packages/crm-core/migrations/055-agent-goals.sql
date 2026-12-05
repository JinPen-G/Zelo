-- CRM Agent business drafts; public Task/Run/approval/model ledgers remain their original authorities.
CREATE TABLE `crm_agent_goals` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `owner_id` VARCHAR(191) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `state` VARCHAR(20) NOT NULL,
  `created_at` DATETIME(3) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  INDEX `crm_agent_goal_owner` (`tenant_id`, `owner_id`, `state`, `created_at`, `id`),
  CONSTRAINT `crm_agent_goal_settings_fk` FOREIGN KEY (`tenant_id`) REFERENCES `crm_settings` (`tenant_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_agent_goal_state_check` CHECK (`revision`>0 AND `state` IN ('draft','archived'))
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_agent_goal_versions` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `goal_id` VARCHAR(36) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `action` VARCHAR(20) NOT NULL,
  `recorded_at` DATETIME(3) NOT NULL,
  `plan_version` BIGINT UNSIGNED NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `goal_id`, `revision`),
  CONSTRAINT `crm_agent_goal_version_fk` FOREIGN KEY (`tenant_id`, `goal_id`) REFERENCES `crm_agent_goals` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_agent_goal_action_check` CHECK (`revision`>0 AND `action` IN ('created','updated','plan_saved','archived'))
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_agent_goal_operations` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `operation_id` VARCHAR(36) NOT NULL,
  `goal_id` VARCHAR(36) NOT NULL,
  `actor_id` VARCHAR(191) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `result` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `operation_id`),
  INDEX `crm_agent_goal_operation_owner` (`tenant_id`, `actor_id`, `goal_id`),
  CONSTRAINT `crm_agent_goal_operation_fk` FOREIGN KEY (`tenant_id`, `goal_id`) REFERENCES `crm_agent_goals` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
