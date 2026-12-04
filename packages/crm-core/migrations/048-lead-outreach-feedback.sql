-- Original customer and lead reports share one event and pending ledger.
ALTER TABLE `crm_outreach_feedback`
  MODIFY COLUMN `customer_id` VARCHAR(36) NULL,
  MODIFY COLUMN `point_id` VARCHAR(36) NULL,
  ADD COLUMN `lead_id` VARCHAR(36) NULL,
  ADD COLUMN `lead_point_id` VARCHAR(36) NULL,
  ADD INDEX `crm_outreach_feedback_lead` (`tenant_id`, `lead_id`, `owner_id`, `recorded_at`, `id`),
  ADD INDEX `crm_outreach_feedback_lead_stop` (`tenant_id`, `lead_id`, `purpose`, `kind`, `recorded_at`),
  ADD CONSTRAINT `crm_outreach_feedback_lead_fk` FOREIGN KEY (`tenant_id`, `lead_id`) REFERENCES `crm_leads` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `crm_outreach_feedback_lead_point_fk` FOREIGN KEY (`tenant_id`, `lead_point_id`) REFERENCES `crm_lead_contact_points` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `crm_outreach_feedback_target` CHECK (
    (`customer_id` IS NOT NULL AND `point_id` IS NOT NULL AND `lead_id` IS NULL AND `lead_point_id` IS NULL)
    OR (`customer_id` IS NULL AND `contact_id` IS NULL AND `point_id` IS NULL AND `lead_id` IS NOT NULL AND `lead_point_id` IS NOT NULL)
  );

ALTER TABLE `crm_outreach_feedback_pending`
  MODIFY COLUMN `customer_id` VARCHAR(36) NULL,
  ADD COLUMN `lead_id` VARCHAR(36) NULL,
  ADD INDEX `crm_feedback_pending_lead` (`tenant_id`, `lead_id`, `owner_id`, `recorded_at`, `id`),
  ADD INDEX `crm_feedback_pending_lead_hold` (`tenant_id`, `lead_id`, `destination_key`, `state`, `kind`),
  ADD CONSTRAINT `crm_feedback_pending_lead_fk` FOREIGN KEY (`tenant_id`, `lead_id`) REFERENCES `crm_leads` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `crm_feedback_pending_target` CHECK (
    (`customer_id` IS NOT NULL AND `lead_id` IS NULL)
    OR (`customer_id` IS NULL AND `contact_id` IS NULL AND `lead_id` IS NOT NULL)
  );
