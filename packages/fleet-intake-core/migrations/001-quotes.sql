-- 仅本Core自有结构；不初始化账号、密码、公共角色或默认业务数据。
CREATE TABLE `core_fleet_intake_settings` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `created_by` VARCHAR(96) NOT NULL,
  `created_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`tenant_id`),
  CONSTRAINT `fleet_settings_revision` CHECK (`revision` BETWEEN 1 AND 9007199254740991)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `core_fleet_intake_members` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `member_id` VARCHAR(96) NOT NULL,
  `data` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `member_id`),
  CONSTRAINT `fleet_members_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `core_fleet_intake_settings` (`tenant_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `core_fleet_intake_plans` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `code` VARCHAR(80) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `data` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `code`),
  CONSTRAINT `fleet_plan_revision` CHECK (`revision` BETWEEN 1 AND 9007199254740991),
  CONSTRAINT `fleet_plans_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `core_fleet_intake_settings` (`tenant_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `core_fleet_intake_counters` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `day` CHAR(10) NOT NULL,
  `sequence` SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (`tenant_id`, `day`),
  CONSTRAINT `fleet_counter_limit` CHECK (`sequence` BETWEEN 1 AND 999),
  CONSTRAINT `fleet_counters_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `core_fleet_intake_settings` (`tenant_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `core_fleet_intake_reservations` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `number` VARCHAR(10) NOT NULL,
  `owner_id` VARCHAR(96) NOT NULL,
  PRIMARY KEY (`tenant_id`, `number`),
  CONSTRAINT `fleet_reservations_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `core_fleet_intake_settings` (`tenant_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `core_fleet_intake_quotes` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `number` VARCHAR(10) NOT NULL,
  `owner_id` VARCHAR(96) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `status` VARCHAR(20) NOT NULL,
  `first_reviewer_id` VARCHAR(96) NULL,
  `customer` VARCHAR(500) NOT NULL,
  `data` JSON NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`tenant_id`, `number`),
  INDEX `fleet_quotes_owner` (`tenant_id`, `owner_id`, `updated_at`),
  INDEX `fleet_quotes_review` (`tenant_id`, `status`, `first_reviewer_id`, `updated_at`),
  CONSTRAINT `fleet_quote_revision` CHECK (`revision` BETWEEN 1 AND 9007199254740991),
  CONSTRAINT `fleet_quote_state` CHECK (`status` IN ('draft', 'pending', 'approved', 'returned')),
  CONSTRAINT `fleet_quote_reservation` FOREIGN KEY (`tenant_id`, `number`) REFERENCES `core_fleet_intake_reservations` (`tenant_id`, `number`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `core_fleet_intake_operations` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `operation_id` VARCHAR(36) NOT NULL,
  `actor_id` VARCHAR(96) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `action` VARCHAR(40) NOT NULL,
  `result` JSON NOT NULL,
  `created_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`tenant_id`, `operation_id`),
  INDEX `fleet_operations_actor` (`tenant_id`, `actor_id`, `created_at`),
  CONSTRAINT `fleet_operations_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `core_fleet_intake_settings` (`tenant_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `core_fleet_intake_notices` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `notice_key` VARCHAR(240) NOT NULL,
  `number` VARCHAR(10) NOT NULL,
  `recipient_id` VARCHAR(96) NOT NULL,
  `data` JSON NOT NULL,
  `state` VARCHAR(20) NOT NULL,
  `sent_at` DATETIME(3) NULL,
  PRIMARY KEY (`tenant_id`, `notice_key`),
  INDEX `fleet_notices_pending` (`tenant_id`, `state`),
  CONSTRAINT `fleet_notice_state` CHECK (`state` IN ('pending', 'unconfigured', 'sending', 'sent', 'failed', 'unknown', 'cancelled')),
  CONSTRAINT `fleet_notice_quote` FOREIGN KEY (`tenant_id`, `number`) REFERENCES `core_fleet_intake_quotes` (`tenant_id`, `number`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
