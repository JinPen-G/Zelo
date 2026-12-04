-- 群组唯一键保留原编号规则；一个案件最多预留一个首购群组。
CREATE TABLE `core_fleet_intake_groups` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `group_key` VARCHAR(600) NOT NULL,
  `group_type` VARCHAR(12) NOT NULL,
  `group_value` VARCHAR(120) NOT NULL,
  `group_name` VARCHAR(120) NOT NULL,
  `group_position` VARCHAR(12) NOT NULL,
  `group_number` BIGINT UNSIGNED NULL,
  `customer` VARCHAR(500) NOT NULL,
  `sales` VARCHAR(200) NOT NULL,
  `reserved_for` VARCHAR(10) NULL,
  `reservation_id` VARCHAR(36) NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (`tenant_id`, `group_key`),
  UNIQUE INDEX `fleet_group_reservation` (`tenant_id`, `reserved_for`),
  INDEX `fleet_group_sequence` (`tenant_id`, `group_type`, `group_number`),
  CONSTRAINT `fleet_group_revision` CHECK (`revision` BETWEEN 1 AND 9007199254740991),
  CONSTRAINT `fleet_group_reservation_pair` CHECK ((`reserved_for` IS NULL) = (`reservation_id` IS NULL)),
  CONSTRAINT `fleet_group_quote` FOREIGN KEY (`tenant_id`, `reserved_for`) REFERENCES `core_fleet_intake_quotes` (`tenant_id`, `number`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `fleet_group_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `core_fleet_intake_settings` (`tenant_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
