-- Forward-only target separation on the original outreach intent/review/receipt ledger.
-- Existing customer snapshots and operation receipts retain their original bytes and identities.
ALTER TABLE `crm_outreach_intents`
  MODIFY COLUMN `customer_id` VARCHAR(36) NULL,
  MODIFY COLUMN `point_id` VARCHAR(36) NULL,
  ADD COLUMN `lead_id` VARCHAR(36) NULL,
  ADD COLUMN `lead_point_id` VARCHAR(36) NULL,
  ADD INDEX `crm_outreach_lead_list` (`tenant_id`, `lead_id`, `owner_id`, `created_at`, `id`),
  ADD INDEX `crm_outreach_lead_pending` (`tenant_id`, `lead_id`, `state`, `id`),
  ADD CONSTRAINT `crm_outreach_lead_fk` FOREIGN KEY (`tenant_id`, `lead_id`) REFERENCES `crm_leads` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `crm_outreach_lead_point_fk` FOREIGN KEY (`tenant_id`, `lead_point_id`) REFERENCES `crm_lead_contact_points` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `crm_outreach_target_valid` CHECK (
    (`customer_id` IS NOT NULL AND `point_id` IS NOT NULL AND `lead_id` IS NULL AND `lead_point_id` IS NULL)
    OR (`customer_id` IS NULL AND `contact_id` IS NULL AND `point_id` IS NULL AND `lead_id` IS NOT NULL AND `lead_point_id` IS NOT NULL)
  );
