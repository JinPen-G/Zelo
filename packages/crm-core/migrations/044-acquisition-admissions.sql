-- One candidate owns one immutable admitted result. Pending assignments do not create sales objects.
CREATE TABLE `crm_acquisition_admissions` (
  `tenant_id` VARCHAR(36) NOT NULL,
  `candidate_id` VARCHAR(36) NOT NULL,
  `plan_id` VARCHAR(36) NOT NULL,
  `owner_id` VARCHAR(200) NOT NULL,
  `revision` BIGINT NOT NULL,
  `candidate_revision` BIGINT NOT NULL,
  `state` VARCHAR(24) NOT NULL,
  `intent_hash` CHAR(64) NOT NULL,
  `lead_id` VARCHAR(36) NULL,
  `created_at` DATETIME(3) NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,
  `value` JSON NOT NULL,
  PRIMARY KEY (`tenant_id`, `candidate_id`),
  UNIQUE INDEX `crm_acquisition_admitted_lead` (`tenant_id`, `lead_id`),
  INDEX `crm_acquisition_assignment_owner` (`tenant_id`, `owner_id`, `state`, `updated_at`, `candidate_id`),
  INDEX `crm_acquisition_admission_plan` (`tenant_id`, `plan_id`, `state`),
  CONSTRAINT `crm_acquisition_admission_candidate` FOREIGN KEY (`tenant_id`, `candidate_id`) REFERENCES `crm_acquisition_candidates` (`tenant_id`, `id`),
  CONSTRAINT `crm_acquisition_admission_plan` FOREIGN KEY (`tenant_id`, `plan_id`) REFERENCES `crm_acquisition_plans` (`tenant_id`, `id`),
  CONSTRAINT `crm_acquisition_admission_lead` FOREIGN KEY (`tenant_id`, `lead_id`) REFERENCES `crm_leads` (`tenant_id`, `id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
