-- 第18公共迁移仅提供显式关系与原执行引用。原事件/AsyncJob状态及旧SQL保持。
CREATE UNIQUE INDEX `automation_execution_tenant_identity` ON `automation_executions` (`tenantId`,`id`);

CREATE TABLE `collaboration_mappings` (
  `tenantId` VARCHAR(191) NOT NULL, `id` VARCHAR(128) NOT NULL,
  `definitionId` VARCHAR(80) NOT NULL, `definitionVersion` INTEGER NOT NULL,
  `sourceCoreId` VARCHAR(64) NOT NULL, `targetCoreId` VARCHAR(64) NOT NULL,
  `sourceKey` CHAR(64) NOT NULL, `revision` INTEGER NOT NULL, `active` BOOLEAN NOT NULL,
  `value` JSON NOT NULL, `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`tenantId`,`id`),
  INDEX `collaboration_mapping_source_idx` (`tenantId`,`definitionId`,`definitionVersion`,`sourceKey`,`id`),
  INDEX `collaboration_mapping_cores_idx` (`tenantId`,`sourceCoreId`,`targetCoreId`,`active`),
  CONSTRAINT `collaboration_mappings_tenant_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `collaboration_mapping_versions` (
  `tenantId` VARCHAR(191) NOT NULL, `mappingId` VARCHAR(128) NOT NULL, `revision` INTEGER NOT NULL,
  `operationId` VARCHAR(128) NOT NULL, `actorId` VARCHAR(191) NOT NULL, `fingerprint` CHAR(64) NOT NULL,
  `value` JSON NOT NULL, `createdAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`tenantId`,`mappingId`,`revision`),
  UNIQUE INDEX `collaboration_mapping_operation_key` (`tenantId`,`operationId`),
  CONSTRAINT `collaboration_mapping_versions_mapping_fkey` FOREIGN KEY (`tenantId`,`mappingId`) REFERENCES `collaboration_mappings` (`tenantId`,`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `collaboration_runs` (
  `tenantId` VARCHAR(191) NOT NULL, `id` VARCHAR(128) NOT NULL,
  `definitionId` VARCHAR(80) NOT NULL, `definitionVersion` INTEGER NOT NULL,
  `sourceCoreId` VARCHAR(64) NOT NULL, `targetCoreId` VARCHAR(64) NOT NULL,
  `sourceEventId` VARCHAR(128) NOT NULL, `delegateUserId` VARCHAR(191) NOT NULL,
  `revision` INTEGER NOT NULL, `status` VARCHAR(32) NOT NULL,
  `value` JSON NOT NULL, `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`tenantId`,`id`),
  UNIQUE INDEX `collaboration_run_event_key` (`tenantId`,`definitionId`,`definitionVersion`,`sourceEventId`),
  INDEX `collaboration_run_cores_idx` (`tenantId`,`sourceCoreId`,`targetCoreId`,`status`),
  CONSTRAINT `collaboration_runs_tenant_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `collaboration_steps` (
  `tenantId` VARCHAR(191) NOT NULL, `runId` VARCHAR(128) NOT NULL,
  `stepId` VARCHAR(80) NOT NULL, `eventId` VARCHAR(128) NOT NULL, `automationExecutionId` VARCHAR(191) NOT NULL,
  PRIMARY KEY (`tenantId`,`runId`,`stepId`),
  UNIQUE INDEX `collaboration_step_execution_key` (`tenantId`,`automationExecutionId`),
  CONSTRAINT `collaboration_steps_run_fkey` FOREIGN KEY (`tenantId`,`runId`) REFERENCES `collaboration_runs` (`tenantId`,`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `collaboration_steps_execution_fkey` FOREIGN KEY (`tenantId`,`automationExecutionId`) REFERENCES `automation_executions` (`tenantId`,`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
