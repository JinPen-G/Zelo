-- 电信清册固定批次与空卡绑定独立于门号主档。替卡确认只在所核批次有效。
CREATE TABLE `core_fleet_intake_sim_carrier_meta` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `snapshot_id` VARCHAR(36) NOT NULL,
  `imported_at` DATETIME(3) NOT NULL,
  `active_status` VARCHAR(120) NOT NULL,
  PRIMARY KEY (`tenant_id`),
  CONSTRAINT `fleet_sim_carrier_meta_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `core_fleet_intake_settings` (`tenant_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `core_fleet_intake_sim_carrier_rows` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `number` VARCHAR(16) NOT NULL,
  `iccid` VARCHAR(22) NOT NULL,
  `status` VARCHAR(120) NOT NULL,
  PRIMARY KEY (`tenant_id`, `number`),
  UNIQUE INDEX `fleet_sim_carrier_card` (`tenant_id`, `iccid`),
  CONSTRAINT `fleet_sim_carrier_rows_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `core_fleet_intake_sim_carrier_meta` (`tenant_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `core_fleet_intake_sim_blank_cards` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `iccid` VARCHAR(22) NOT NULL,
  `imported_at` DATETIME(3) NOT NULL,
  `bound_number` VARCHAR(16) NULL,
  `bound_at` DATETIME(3) NULL,
  `bound_by` VARCHAR(96) NULL,
  `snapshot_id` VARCHAR(36) NULL,
  PRIMARY KEY (`tenant_id`, `iccid`),
  INDEX `fleet_sim_blank_target` (`tenant_id`, `bound_number`),
  CONSTRAINT `fleet_sim_blank_number` FOREIGN KEY (`tenant_id`, `bound_number`) REFERENCES `core_fleet_intake_sims` (`tenant_id`, `number`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `fleet_sim_blank_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `core_fleet_intake_settings` (`tenant_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
