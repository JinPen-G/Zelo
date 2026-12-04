-- Lead sequences share the original bounded run/step/version/operation ledger.
ALTER TABLE `crm_outreach_runs`
  MODIFY COLUMN `customer_id` VARCHAR(36) NULL,
  ADD COLUMN `lead_id` VARCHAR(36) NULL,
  ADD INDEX `crm_outreach_run_lead` (`tenant_id`, `lead_id`, `owner_id`, `created_at`, `id`),
  ADD CONSTRAINT `crm_outreach_run_lead_fk` FOREIGN KEY (`tenant_id`, `lead_id`) REFERENCES `crm_leads` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `crm_outreach_run_primary_valid` CHECK (
    (`customer_id` IS NOT NULL AND `lead_id` IS NULL)
    OR (`customer_id` IS NULL AND `contact_id` IS NULL AND `lead_id` IS NOT NULL)
  );
