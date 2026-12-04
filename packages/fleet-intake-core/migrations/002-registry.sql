-- 客户与业务关系独立归本Core；人员主键只引用当前底座成员，不复制账号或密码。
CREATE TABLE `core_fleet_intake_customers` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `lookup_key` VARCHAR(600) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `data` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  UNIQUE INDEX `fleet_customer_key` (`tenant_id`, `lookup_key`),
  CONSTRAINT `fleet_customer_revision` CHECK (`revision` BETWEEN 1 AND 9007199254740991),
  CONSTRAINT `fleet_customer_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `core_fleet_intake_settings` (`tenant_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `core_fleet_intake_regions` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `name_key` VARCHAR(320) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `data` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  UNIQUE INDEX `fleet_region_key` (`tenant_id`, `name_key`),
  CONSTRAINT `fleet_region_revision` CHECK (`revision` BETWEEN 1 AND 9007199254740991),
  CONSTRAINT `fleet_region_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `core_fleet_intake_settings` (`tenant_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `core_fleet_intake_targets` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `year` SMALLINT UNSIGNED NOT NULL,
  `sales_id` VARCHAR(96) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `amounts` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `year`, `sales_id`),
  CONSTRAINT `fleet_target_year` CHECK (`year` BETWEEN 1900 AND 9999),
  CONSTRAINT `fleet_target_revision` CHECK (`revision` BETWEEN 1 AND 9007199254740991),
  CONSTRAINT `fleet_target_member` FOREIGN KEY (`tenant_id`, `sales_id`) REFERENCES `core_fleet_intake_members` (`tenant_id`, `member_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
