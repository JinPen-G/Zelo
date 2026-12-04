-- 车机 CID 同租户唯一，每案最多占用一个 CID。手工占用没有案件号。
CREATE TABLE `core_fleet_intake_cids` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `cid_key` VARCHAR(600) NOT NULL,
  `cid` VARCHAR(120) NOT NULL,
  `model_id` VARCHAR(36) NOT NULL,
  `model` VARCHAR(120) NOT NULL,
  `group_name` VARCHAR(120) NULL,
  `customer` VARCHAR(500) NULL,
  `assigned_at` DATETIME(3) NULL,
  `case_number` VARCHAR(10) NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (`tenant_id`, `cid_key`),
  UNIQUE INDEX `fleet_cid_case` (`tenant_id`, `case_number`),
  INDEX `fleet_cid_model` (`tenant_id`, `model_id`),
  CONSTRAINT `fleet_cid_revision` CHECK (`revision` BETWEEN 1 AND 9007199254740991),
  CONSTRAINT `fleet_cid_quote` FOREIGN KEY (`tenant_id`, `case_number`) REFERENCES `core_fleet_intake_quotes` (`tenant_id`, `number`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `fleet_cid_equipment` FOREIGN KEY (`tenant_id`, `model_id`) REFERENCES `core_fleet_intake_equipment` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
