-- Additive collaboration metadata. No Task outcomes, billing or business facts are rewritten.

CREATE TABLE `ai_collaborations` (
  `id` VARCHAR(36) NOT NULL,
  `scopeId` VARCHAR(36) NOT NULL,
  `scopeKind` ENUM('platform', 'tenant', 'workspace') NOT NULL,
  `ownerId` VARCHAR(191) NOT NULL,
  `rootTaskId` VARCHAR(36) NOT NULL,
  `creationKey` VARCHAR(128) NOT NULL,
  `creationFingerprint` CHAR(64) NOT NULL,
  `templateId` VARCHAR(128) NOT NULL,
  `templateVersion` INTEGER UNSIGNED NOT NULL,
  `mode` VARCHAR(16) NOT NULL,
  `confirmedInputHash` CHAR(64) NOT NULL,
  `policyRevision` INTEGER UNSIGNED NOT NULL,
  `revision` INTEGER UNSIGNED NOT NULL DEFAULT 1,
  `planRevision` INTEGER UNSIGNED NOT NULL DEFAULT 0,
  `activeGrantId` VARCHAR(36) NULL,
  `expiresAt` DATETIME(3) NOT NULL,
  `cancelRequestedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `ai_collaboration_scope_id` (`scopeId`, `id`),
  UNIQUE INDEX `ai_collaboration_root_task` (`scopeId`, `rootTaskId`),
  UNIQUE INDEX `ai_collaboration_creation_key` (`scopeId`, `ownerId`, `creationKey`),
  INDEX `ai_collaboration_owner` (`scopeId`, `ownerId`, `createdAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ai_collaboration_plans` (
  `scopeId` VARCHAR(36) NOT NULL,
  `collaborationId` VARCHAR(36) NOT NULL,
  `revision` INTEGER UNSIGNED NOT NULL,
  `mutationRevision` INTEGER UNSIGNED NOT NULL,
  `requestHash` CHAR(64) NOT NULL,
  `contentHash` CHAR(64) NOT NULL,
  `content` JSON NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`scopeId`, `collaborationId`, `revision`),
  UNIQUE INDEX `ai_collaboration_plan_mutation` (`scopeId`, `collaborationId`, `mutationRevision`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ai_collaboration_plan_nodes` (
  `scopeId` VARCHAR(36) NOT NULL,
  `collaborationId` VARCHAR(36) NOT NULL,
  `planRevision` INTEGER UNSIGNED NOT NULL,
  `nodeId` VARCHAR(64) NOT NULL,
  `taskKey` VARCHAR(128) NOT NULL,
  `dispatchKey` VARCHAR(128) NOT NULL,
  `inputRevision` INTEGER UNSIGNED NOT NULL,
  `inputHash` CHAR(64) NOT NULL,
  PRIMARY KEY (`scopeId`, `collaborationId`, `planRevision`, `nodeId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ai_collaboration_grants` (
  `id` VARCHAR(36) NOT NULL,
  `scopeId` VARCHAR(36) NOT NULL,
  `collaborationId` VARCHAR(36) NOT NULL,
  `actorId` VARCHAR(191) NOT NULL,
  `sourceSessionId` VARCHAR(191) NOT NULL,
  `sourceSessionWorkspaceId` VARCHAR(191) NULL,
  `operationKey` VARCHAR(128) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `confirmedInputHash` CHAR(64) NOT NULL,
  `policyRevision` INTEGER UNSIGNED NOT NULL,
  `actionPolicyRevision` INTEGER UNSIGNED NOT NULL,
  `purpose` VARCHAR(64) NOT NULL,
  `expiresAt` DATETIME(3) NOT NULL,
  `revokedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `ai_collaboration_grant_scope_id` (`scopeId`, `collaborationId`, `id`),
  UNIQUE INDEX `ai_collaboration_grant_operation` (`scopeId`, `collaborationId`, `operationKey`),
  INDEX `ai_collaboration_grant_session` (`sourceSessionId`, `revokedAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ai_collaboration_dispatches` (
  `scopeId` VARCHAR(36) NOT NULL,
  `collaborationId` VARCHAR(36) NOT NULL,
  `nodeId` VARCHAR(64) NOT NULL,
  `dispatchKey` VARCHAR(128) NOT NULL,
  `taskId` VARCHAR(36) NOT NULL,
  `planRevision` INTEGER UNSIGNED NOT NULL,
  `inputRevision` INTEGER UNSIGNED NOT NULL,
  `inputHash` CHAR(64) NOT NULL,
  `grantId` VARCHAR(36) NOT NULL,
  `fence` BIGINT UNSIGNED NOT NULL DEFAULT 1,
  `holderId` VARCHAR(128) NOT NULL,
  `leaseExpiresAt` DATETIME(3) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`scopeId`, `collaborationId`, `nodeId`),
  UNIQUE INDEX `ai_collaboration_dispatch_key` (`scopeId`, `dispatchKey`),
  UNIQUE INDEX `ai_collaboration_dispatch_task` (`scopeId`, `taskId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ai_collaboration_policies` (
  `scopeId` VARCHAR(36) NOT NULL,
  `scopeKind` ENUM('platform', 'tenant', 'workspace') NOT NULL,
  `templateId` VARCHAR(128) NOT NULL,
  `templateVersion` INTEGER UNSIGNED NOT NULL,
  `revision` INTEGER UNSIGNED NOT NULL,
  `enabled` BOOLEAN NOT NULL DEFAULT false,
  `configuration` JSON NOT NULL,
  `configurationHash` CHAR(64) NOT NULL,
  `expiresAt` DATETIME(3) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`scopeId`, `templateId`, `templateVersion`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `ai_collaborations` ADD CONSTRAINT `ai_collaborations_scopeId_scopeKind_fkey` FOREIGN KEY (`scopeId`, `scopeKind`) REFERENCES `ai_scopes` (`id`, `kind`) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE `ai_collaborations` ADD CONSTRAINT `ai_collaborations_scopeId_rootTaskId_fkey` FOREIGN KEY (`scopeId`, `rootTaskId`) REFERENCES `ai_tasks` (`scopeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE `ai_collaboration_plans` ADD CONSTRAINT `ai_collaboration_plans_scopeId_collaborationId_fkey` FOREIGN KEY (`scopeId`, `collaborationId`) REFERENCES `ai_collaborations` (`scopeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE `ai_collaboration_plan_nodes` ADD CONSTRAINT `ai_collaboration_node_plan_fk` FOREIGN KEY (`scopeId`, `collaborationId`, `planRevision`) REFERENCES `ai_collaboration_plans` (`scopeId`, `collaborationId`, `revision`) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE `ai_collaboration_grants` ADD CONSTRAINT `ai_collaboration_grants_scopeId_collaborationId_fkey` FOREIGN KEY (`scopeId`, `collaborationId`) REFERENCES `ai_collaborations` (`scopeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE `ai_collaboration_dispatches` ADD CONSTRAINT `ai_collaboration_dispatches_scopeId_collaborationId_fkey` FOREIGN KEY (`scopeId`, `collaborationId`) REFERENCES `ai_collaborations` (`scopeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE `ai_collaboration_dispatches` ADD CONSTRAINT `ai_collaboration_dispatches_scopeId_taskId_fkey` FOREIGN KEY (`scopeId`, `taskId`) REFERENCES `ai_tasks` (`scopeId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE `ai_collaboration_dispatches` ADD CONSTRAINT `ai_collaboration_dispatches_scopeId_collaborationId_grantId_fkey` FOREIGN KEY (`scopeId`, `collaborationId`, `grantId`) REFERENCES `ai_collaboration_grants` (`scopeId`, `collaborationId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE `ai_collaboration_policies` ADD CONSTRAINT `ai_collaboration_policies_scopeId_scopeKind_fkey` FOREIGN KEY (`scopeId`, `scopeKind`) REFERENCES `ai_scopes` (`id`, `kind`) ON DELETE RESTRICT ON UPDATE RESTRICT;
