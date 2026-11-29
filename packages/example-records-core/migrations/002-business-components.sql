ALTER TABLE `core_example_records_items` ADD COLUMN `category` VARCHAR(20) NOT NULL DEFAULT 'general', ADD COLUMN `visibility` VARCHAR(16) NOT NULL DEFAULT 'private';
CREATE TABLE `core_example_records_bc_locks` (
  `tenant_id` VARCHAR(64) NOT NULL,
  `object_type` VARCHAR(48) NOT NULL,
  PRIMARY KEY (`tenant_id`, `object_type`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
CREATE TABLE `core_example_records_bc` (
  `tenant_id` VARCHAR(64) NOT NULL,
  `object_type` VARCHAR(48) NOT NULL,
  `kind` VARCHAR(16) NOT NULL,
  `id` VARCHAR(64) NOT NULL,
  `owner_id` VARCHAR(64) NOT NULL,
  `revision` INT UNSIGNED NOT NULL,
  `body` JSON NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`tenant_id`, `object_type`, `kind`, `id`),
  INDEX `owner_lookup` (`tenant_id`, `object_type`, `kind`, `owner_id`, `id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
CREATE TABLE `core_example_records_bc_history` (
  `tenant_id` VARCHAR(64) NOT NULL,
  `object_type` VARCHAR(48) NOT NULL,
  `kind` VARCHAR(16) NOT NULL,
  `id` VARCHAR(64) NOT NULL,
  `owner_id` VARCHAR(64) NOT NULL,
  `revision` INT UNSIGNED NOT NULL,
  `body` JSON NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,
  `actor_id` VARCHAR(64) NOT NULL,
  PRIMARY KEY (`tenant_id`, `object_type`, `kind`, `id`, `revision`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
