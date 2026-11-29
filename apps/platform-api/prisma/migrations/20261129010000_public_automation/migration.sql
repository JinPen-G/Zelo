-- 可靠事件/不可变规则/原AsyncJob领取关联。旧账与SQL不改写，默认没有worker派发。
CREATE TABLE `automation_events` (
  `tenantId` VARCHAR(191) NOT NULL, `id` VARCHAR(128) NOT NULL,
  `coreId` VARCHAR(64) NOT NULL, `eventType` VARCHAR(80) NOT NULL, `eventVersion` INTEGER NOT NULL,
  `objectKey` CHAR(64) NOT NULL, `sequenceNo` BIGINT NULL,
  `envelope` JSON NOT NULL, `fingerprint` CHAR(64) NOT NULL, `handoff` VARCHAR(32) NOT NULL,
  `receiptReference` VARCHAR(191) NULL, `state` VARCHAR(32) NOT NULL,
  `occurredAt` DATETIME(3) NOT NULL, `recordedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `replayUntil` DATETIME(3) NOT NULL,
  PRIMARY KEY (`tenantId`,`id`),
  INDEX `automation_event_source_idx` (`tenantId`,`coreId`,`eventType`,`recordedAt`,`id`),
  INDEX `automation_event_retention_idx` (`tenantId`,`replayUntil`),
  CONSTRAINT `automation_events_tenant_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `automation_object_positions` (
  `tenantId` VARCHAR(191) NOT NULL, `objectKey` CHAR(64) NOT NULL, `sequenceNo` BIGINT NOT NULL,
  PRIMARY KEY (`tenantId`,`objectKey`),
  CONSTRAINT `automation_object_positions_tenant_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `automation_receipt_cursors` (
  `tenantId` VARCHAR(191) NOT NULL, `coreId` VARCHAR(64) NOT NULL, `sourceId` VARCHAR(80) NOT NULL,
  `cursor` VARCHAR(191) NULL, `revision` INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (`tenantId`,`coreId`,`sourceId`),
  CONSTRAINT `automation_receipt_cursors_tenant_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `automation_rules` (
  `tenantId` VARCHAR(191) NOT NULL, `id` VARCHAR(191) NOT NULL, `name` VARCHAR(100) NOT NULL,
  `revision` INTEGER NOT NULL DEFAULT 1, `enabled` BOOLEAN NOT NULL DEFAULT false, `publishedVersion` INTEGER NULL,
  `draft` JSON NOT NULL, `createdBy` VARCHAR(191) NOT NULL, `updatedBy` VARCHAR(191) NOT NULL, `scheduleCursor` DATETIME(3) NULL,
  `lastClaimedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `rateWindowStart` DATETIME(3) NULL, `rateCount` INTEGER NOT NULL DEFAULT 0,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`tenantId`,`id`), INDEX `automation_rule_enabled_idx` (`tenantId`,`enabled`,`id`),
  CONSTRAINT `automation_rules_tenant_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `automation_rule_versions` (
  `tenantId` VARCHAR(191) NOT NULL, `ruleId` VARCHAR(191) NOT NULL, `version` INTEGER NOT NULL,
  `definition` JSON NOT NULL, `definitionHash` CHAR(64) NOT NULL, `delegateUserId` VARCHAR(191) NOT NULL,
  `publishedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`tenantId`,`ruleId`,`version`),
  CONSTRAINT `automation_rule_versions_tenant_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `automation_rule_versions_rule_fkey` FOREIGN KEY (`tenantId`,`ruleId`) REFERENCES `automation_rules` (`tenantId`,`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `automation_executions` (
  `id` VARCHAR(191) NOT NULL, `tenantId` VARCHAR(191) NOT NULL, `ruleId` VARCHAR(191) NOT NULL, `ruleVersion` INTEGER NOT NULL,
  `triggerKey` CHAR(64) NOT NULL, `actionKey` VARCHAR(128) NOT NULL,
  `eventId` VARCHAR(128) NULL, `scheduledFor` DATETIME(3) NULL,
  `fence` INTEGER NOT NULL DEFAULT 0, `claimToken` CHAR(64) NULL, `leaseUntil` DATETIME(3) NULL, `dispatchedAt` DATETIME(3) NULL,
  `reason` VARCHAR(40) NOT NULL, `preparationHash` CHAR(64) NULL, `approvalReference` VARCHAR(191) NULL,
  PRIMARY KEY (`id`), UNIQUE INDEX `automation_execution_action_key` (`actionKey`),
  UNIQUE INDEX `automation_execution_trigger_key` (`tenantId`,`ruleId`,`ruleVersion`,`triggerKey`),
  INDEX `automation_execution_lease_idx` (`tenantId`,`leaseUntil`,`id`),
  CONSTRAINT `automation_executions_job_fkey` FOREIGN KEY (`id`) REFERENCES `AsyncJob` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `automation_executions_tenant_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `automation_executions_version_fkey` FOREIGN KEY (`tenantId`,`ruleId`,`ruleVersion`) REFERENCES `automation_rule_versions` (`tenantId`,`ruleId`,`version`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `automation_executions_event_fkey` FOREIGN KEY (`tenantId`,`eventId`) REFERENCES `automation_events` (`tenantId`,`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `automation_tenants` (
  `tenantId` VARCHAR(191) NOT NULL, `lastClaimedAt` DATETIME(3) NOT NULL, `paused` BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (`tenantId`), INDEX `automation_tenant_fair_idx` (`paused`,`lastClaimedAt`,`tenantId`),
  CONSTRAINT `automation_tenants_tenant_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
