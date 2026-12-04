-- Preserve already registered roots. No current setting may silently become
-- their original policy; missing snapshots require explicit reconciliation.
ALTER TABLE `ai_collaborations`
    ADD COLUMN `policySnapshot` JSON NULL,
    ADD COLUMN `policyHash` CHAR(64) NULL;
