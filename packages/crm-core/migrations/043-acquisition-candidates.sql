-- Acquisition owns plans and source candidates; no lead, person or contact consent is created here.
CREATE TABLE `crm_acquisition_plans` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `owner_id` VARCHAR(200) NOT NULL,
  `revision` BIGINT NOT NULL,
  `state` VARCHAR(24) NOT NULL,
  `published_version` BIGINT NULL,
  `candidate_count` INTEGER NOT NULL,
  `report_count` INTEGER NOT NULL,
  `created_at` DATETIME(3) NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  INDEX `crm_acquisition_plan_owner` (`tenant_id`, `owner_id`, `state`, `created_at`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_acquisition_publications` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `plan_id` VARCHAR(36) NOT NULL,
  `version` BIGINT NOT NULL,
  `definition_hash` CHAR(64) NOT NULL,
  `delegation_hash` CHAR(64) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `plan_id`, `version`),
  CONSTRAINT `crm_acquisition_publication_plan` FOREIGN KEY (`tenant_id`, `plan_id`) REFERENCES `crm_acquisition_plans` (`tenant_id`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_acquisition_candidates` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `plan_id` VARCHAR(36) NOT NULL,
  `owner_id` VARCHAR(200) NOT NULL,
  `published_version` BIGINT NOT NULL,
  `revision` BIGINT NOT NULL,
  `state` VARCHAR(24) NOT NULL,
  `service_id` VARCHAR(36) NOT NULL,
  `external_key` CHAR(64) NOT NULL,
  `report_count` INTEGER NOT NULL,
  `created_at` DATETIME(3) NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  UNIQUE INDEX `crm_acquisition_source_external` (`tenant_id`, `external_key`),
  INDEX `crm_acquisition_candidate_owner` (`tenant_id`, `plan_id`, `owner_id`, `state`, `created_at`, `id`),
  CONSTRAINT `crm_acquisition_candidate_publication` FOREIGN KEY (`tenant_id`, `plan_id`, `published_version`) REFERENCES `crm_acquisition_publications` (`tenant_id`, `plan_id`, `version`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_acquisition_reports` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `id` VARCHAR(36) NOT NULL,
  `plan_id` VARCHAR(36) NOT NULL,
  `owner_id` VARCHAR(200) NOT NULL,
  `candidate_id` VARCHAR(36) NULL,
  `service_id` VARCHAR(36) NOT NULL,
  `event_key` CHAR(64) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `recorded_at` DATETIME(3) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `id`),
  UNIQUE INDEX `crm_acquisition_source_event` (`tenant_id`, `event_key`),
  INDEX `crm_acquisition_candidate_reports` (`tenant_id`, `plan_id`, `candidate_id`, `owner_id`, `recorded_at`, `id`),
  CONSTRAINT `crm_acquisition_report_plan` FOREIGN KEY (`tenant_id`, `plan_id`) REFERENCES `crm_acquisition_plans` (`tenant_id`, `id`),
  CONSTRAINT `crm_acquisition_report_candidate` FOREIGN KEY (`tenant_id`, `candidate_id`) REFERENCES `crm_acquisition_candidates` (`tenant_id`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_acquisition_versions` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `target_kind` VARCHAR(24) NOT NULL,
  `target_id` VARCHAR(36) NOT NULL,
  `revision` BIGINT NOT NULL,
  `actor_id` VARCHAR(200) NULL,
  `action` VARCHAR(40) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `target_kind`, `target_id`, `revision`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `crm_acquisition_operations` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `operation_id` VARCHAR(36) NOT NULL,
  `plan_id` VARCHAR(36) NOT NULL,
  `actor_id` VARCHAR(200) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `result` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `operation_id`),
  CONSTRAINT `crm_acquisition_operation_plan` FOREIGN KEY (`tenant_id`, `plan_id`) REFERENCES `crm_acquisition_plans` (`tenant_id`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
