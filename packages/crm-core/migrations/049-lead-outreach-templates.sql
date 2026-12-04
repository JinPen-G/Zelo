-- Lead-scoped immutable templates use the original authorization/version/use/receipt ledger.
ALTER TABLE `crm_outreach_templates`
  MODIFY COLUMN `customer_id` VARCHAR(36) NULL,
  MODIFY COLUMN `point_id` VARCHAR(36) NULL,
  ADD COLUMN `lead_id` VARCHAR(36) NULL,
  ADD COLUMN `lead_point_id` VARCHAR(36) NULL,
  ADD INDEX `crm_outreach_template_lead` (`tenant_id`, `lead_id`, `owner_id`, `created_at`, `id`),
  ADD CONSTRAINT `crm_outreach_template_lead_fk` FOREIGN KEY (`tenant_id`, `lead_id`) REFERENCES `crm_leads` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `crm_outreach_template_lead_point_fk` FOREIGN KEY (`tenant_id`, `lead_id`, `lead_point_id`) REFERENCES `crm_lead_contact_points` (`tenant_id`, `lead_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `crm_outreach_template_primary_valid` CHECK (
    (`customer_id` IS NOT NULL AND `point_id` IS NOT NULL AND `lead_id` IS NULL AND `lead_point_id` IS NULL)
    OR (`customer_id` IS NULL AND `contact_id` IS NULL AND `point_id` IS NULL AND `lead_id` IS NOT NULL AND `lead_point_id` IS NOT NULL)
  );
