-- 门号主档及不可变业务变更记录。租户内保留案件、卡号与当前 CID 的独占关系。
CREATE TABLE `core_fleet_intake_sims` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `number` VARCHAR(16) NOT NULL,
  `iccid` VARCHAR(22) NULL,
  `state` VARCHAR(16) NOT NULL,
  `case_number` VARCHAR(10) NULL,
  `cid_key` VARCHAR(600) NULL,
  `cid` VARCHAR(120) NULL,
  `customer` VARCHAR(500) NULL,
  `plate` VARCHAR(120) NULL,
  `blocked_iccid` VARCHAR(22) NULL,
  `group_name` VARCHAR(120) NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (`tenant_id`, `number`),
  UNIQUE INDEX `fleet_sim_iccid` (`tenant_id`, `iccid`),
  UNIQUE INDEX `fleet_sim_case` (`tenant_id`, `case_number`),
  UNIQUE INDEX `fleet_sim_cid` (`tenant_id`, `cid_key`),
  CONSTRAINT `fleet_sim_revision` CHECK (`revision` BETWEEN 1 AND 9007199254740991),
  CONSTRAINT `fleet_sim_state` CHECK (`state` IN ('pending','available','reserved','inUse','needsCard','inactive')),
  CONSTRAINT `fleet_sim_quote` FOREIGN KEY (`tenant_id`, `case_number`) REFERENCES `core_fleet_intake_quotes` (`tenant_id`, `number`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `fleet_sim_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `core_fleet_intake_settings` (`tenant_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `core_fleet_intake_sim_events` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `number` VARCHAR(16) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `actor_id` VARCHAR(96) NOT NULL,
  `action` VARCHAR(60) NOT NULL,
  `occurred_at` DATETIME(3) NOT NULL,
  `before_data` JSON NULL,
  `after_data` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `number`, `revision`),
  CONSTRAINT `fleet_sim_event_number` FOREIGN KEY (`tenant_id`, `number`) REFERENCES `core_fleet_intake_sims` (`tenant_id`, `number`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
