-- 设备目录按租户、类别和正规化料号唯一。案件快照不引用可变品名或售价。
CREATE TABLE `core_fleet_intake_equipment` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `kind` VARCHAR(16) NOT NULL,
  `code_key` VARCHAR(320) NOT NULL,
  `status` VARCHAR(16) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `data` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  UNIQUE INDEX `fleet_equipment_code` (`tenant_id`, `kind`, `code_key`),
  INDEX `fleet_equipment_available` (`tenant_id`, `status`, `kind`, `code_key`),
  CONSTRAINT `fleet_equipment_revision` CHECK (`revision` BETWEEN 1 AND 9007199254740991),
  CONSTRAINT `fleet_equipment_kind` CHECK (`kind` IN ('device','accessory')),
  CONSTRAINT `fleet_equipment_status` CHECK (`status` IN ('銷售中','暫停','下架')),
  CONSTRAINT `fleet_equipment_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `core_fleet_intake_settings` (`tenant_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
