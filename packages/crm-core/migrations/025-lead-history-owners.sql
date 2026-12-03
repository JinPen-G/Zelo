-- History management is separate from the original sales owner and source record permissions.
ALTER TABLE `crm_leads`
  ADD COLUMN `history_owner_id` VARCHAR(200) NULL,
  ADD INDEX `crm_lead_history_owner` (`tenant_id`, `history_owner_id`, `state`, `archived`, `id`);
