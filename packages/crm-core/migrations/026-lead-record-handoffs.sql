-- Explicit conversion grants retain the original activity and file bindings.
CREATE TABLE `crm_lead_record_handoffs` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `conversion_id` VARCHAR(36) NOT NULL,
  `customer_id` VARCHAR(36) NOT NULL,
  `lead_id` VARCHAR(36) NOT NULL,
  `record_type` VARCHAR(16) NOT NULL,
  `record_id` VARCHAR(37) NOT NULL,
  `source_type` VARCHAR(20) NOT NULL,
  `source_id` VARCHAR(36) NOT NULL,
  `source_revision` BIGINT UNSIGNED NULL,
  `content_hash` CHAR(64) NOT NULL,
  `transferred_at` DATETIME(3) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `conversion_id`, `record_type`, `record_id`),
  UNIQUE INDEX `crm_lead_record_once` (`tenant_id`, `lead_id`, `record_type`, `record_id`),
  INDEX `crm_lead_record_customer` (`tenant_id`, `customer_id`, `record_type`, `record_id`),
  CONSTRAINT `crm_lead_record_kind` CHECK (`record_type` IN ('activity', 'attachment')),
  CONSTRAINT `crm_lead_record_source` CHECK (`source_type` IN ('lead', 'activity')),
  CONSTRAINT `crm_lead_record_conversion_fk` FOREIGN KEY (`tenant_id`, `conversion_id`) REFERENCES `crm_lead_conversions` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_lead_record_customer_fk` FOREIGN KEY (`tenant_id`, `customer_id`) REFERENCES `crm_customers` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `crm_lead_record_lead_fk` FOREIGN KEY (`tenant_id`, `lead_id`) REFERENCES `crm_leads` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
