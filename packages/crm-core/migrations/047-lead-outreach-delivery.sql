-- Extend the original dispatch/frequency/result ledger with an exclusive lead target.
-- Customer dispatch JSON and operation identities retain their original bytes.
ALTER TABLE `crm_outreach_deliveries`
  MODIFY COLUMN `customer_id` VARCHAR(36) NULL,
  ADD COLUMN `lead_id` VARCHAR(36) NULL,
  ADD INDEX `crm_outreach_lead_delivery` (`tenant_id`, `lead_id`, `owner_id`, `fenced_at`, `intent_id`),
  ADD CONSTRAINT `crm_outreach_delivery_lead_fk` FOREIGN KEY (`tenant_id`, `lead_id`) REFERENCES `crm_leads` (`tenant_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `crm_outreach_delivery_target_valid` CHECK (
    (`customer_id` IS NOT NULL AND `lead_id` IS NULL)
    OR (`customer_id` IS NULL AND `contact_id` IS NULL AND `lead_id` IS NOT NULL)
  );
