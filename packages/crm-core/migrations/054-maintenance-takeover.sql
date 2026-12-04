-- CRM human takeover facts, immutable control history and one bounded resume observation.
-- Public automation and CRM outreach keep their original execution and transport ledgers.
CREATE TABLE `crm_maintenance_takeovers` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `recipe_id` VARCHAR(36) NOT NULL,
  `owner_id` VARCHAR(191) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `state` VARCHAR(20) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  INDEX `crm_maintenance_takeover_recipe` (`tenant_id`, `recipe_id`, `owner_id`, `state`),
  CONSTRAINT `crm_maintenance_takeover_recipe_fk` FOREIGN KEY (`tenant_id`, `recipe_id`) REFERENCES `crm_maintenance_recipes` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_maintenance_takeover_state_check` CHECK ((`state`='held' AND `revision`=1) OR (`state`='resumed' AND `revision`=2))
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_maintenance_takeover_versions` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `takeover_id` VARCHAR(36) NOT NULL,
  `recipe_id` VARCHAR(36) NOT NULL,
  `owner_id` VARCHAR(191) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `recorded_at` DATETIME(3) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `takeover_id`, `revision`),
  INDEX `crm_maintenance_takeover_history` (`tenant_id`, `recipe_id`, `owner_id`, `recorded_at`, `takeover_id`, `revision`),
  CONSTRAINT `crm_maintenance_takeover_history_fk` FOREIGN KEY (`tenant_id`, `takeover_id`) REFERENCES `crm_maintenance_takeovers` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_maintenance_takeover_history_recipe_fk` FOREIGN KEY (`tenant_id`, `recipe_id`) REFERENCES `crm_maintenance_recipes` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_maintenance_resume_previews` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `recipe_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `owner_id` VARCHAR(191) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `recipe_id`),
  UNIQUE KEY `crm_maintenance_resume_preview_id` (`tenant_id`, `id`),
  CONSTRAINT `crm_maintenance_resume_preview_recipe_fk` FOREIGN KEY (`tenant_id`, `recipe_id`) REFERENCES `crm_maintenance_recipes` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
