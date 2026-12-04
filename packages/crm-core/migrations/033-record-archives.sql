-- Customer archive events are immutable; business fields, Party identity and original operations remain in their original ledgers.
CREATE TABLE `crm_customer_archive_events` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `customer_id` VARCHAR(36) NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `operation_id` VARCHAR(36) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `customer_id`, `revision`),
  UNIQUE INDEX `crm_customer_archive_operation` (`tenant_id`, `operation_id`),
  CONSTRAINT `crm_customer_archive_revision` CHECK (`revision` >= 1 AND `revision` <= 9007199254740991),
  CONSTRAINT `crm_customer_archive_customer_fk` FOREIGN KEY (`tenant_id`, `customer_id`) REFERENCES `crm_customers` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
