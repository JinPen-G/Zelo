-- Discovery fences spend plan-wide query capacity before I/O. Lease expiry never authorizes another query.
CREATE TABLE `crm_acquisition_discoveries` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `plan_id` VARCHAR(36) NOT NULL,
  `owner_id` VARCHAR(200) NOT NULL,
  `revision` BIGINT NOT NULL,
  `state` VARCHAR(24) NOT NULL,
  `active_plan_id` VARCHAR(36) NULL,
  `next_at` DATETIME(3) NULL,
  `pending_query_id` VARCHAR(36) NULL,
  `lease_token` VARCHAR(36) NULL,
  `lease_until` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  UNIQUE INDEX `crm_acquisition_discovery_active` (`tenant_id`, `active_plan_id`),
  INDEX `crm_acquisition_discovery_due` (`state`, `next_at`, `lease_until`, `id`),
  INDEX `crm_acquisition_discovery_owner` (`tenant_id`, `plan_id`, `owner_id`, `created_at`, `id`),
  CONSTRAINT `crm_acquisition_discovery_plan` FOREIGN KEY (`tenant_id`, `plan_id`) REFERENCES `crm_acquisition_plans` (`tenant_id`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_acquisition_discovery_queries` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `run_id` VARCHAR(36) NOT NULL,
  `plan_id` VARCHAR(36) NOT NULL,
  `owner_id` VARCHAR(200) NOT NULL,
  `sequence` INTEGER NOT NULL,
  `cycle` INTEGER NOT NULL,
  `revision` BIGINT NOT NULL,
  `cursor_hash` CHAR(64) NOT NULL,
  `request_hash` CHAR(64) NOT NULL,
  `state` VARCHAR(24) NOT NULL,
  `issued_at` DATETIME(3) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  UNIQUE INDEX `crm_acquisition_discovery_sequence` (`tenant_id`, `run_id`, `sequence`),
  UNIQUE INDEX `crm_acquisition_discovery_cursor` (`tenant_id`, `run_id`, `cycle`, `cursor_hash`),
  INDEX `crm_acquisition_discovery_plan_queries` (`tenant_id`, `plan_id`, `id`),
  CONSTRAINT `crm_acquisition_discovery_query_run` FOREIGN KEY (`tenant_id`, `run_id`) REFERENCES `crm_acquisition_discoveries` (`tenant_id`, `id`),
  CONSTRAINT `crm_acquisition_discovery_query_plan` FOREIGN KEY (`tenant_id`, `plan_id`) REFERENCES `crm_acquisition_plans` (`tenant_id`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
