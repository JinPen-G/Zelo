-- 外部集成的身份、联邦协议与Webhook运输引用；业务结果保留原动作账。
-- CreateTable
CREATE TABLE `service_identities` (
    `id` VARCHAR(36) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `ownerUserId` VARCHAR(191) NOT NULL,
    `revision` INTEGER NOT NULL,
    `scopes` JSON NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `revokedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `service_identities_expiry_idx`(`tenantId`, `revokedAt`, `expiresAt`, `id`),
    UNIQUE INDEX `service_identities_tenant_id`(`tenantId`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `service_identity_credentials` (
    `id` VARCHAR(36) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `serviceId` VARCHAR(36) NOT NULL,
    `tokenHash` VARCHAR(64) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `revokedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL,
    `lastUsedAt` DATETIME(3) NULL,

    INDEX `service_identity_credentials_service_keys`(`tenantId`, `serviceId`),
    INDEX `service_credentials_history_idx`(`tenantId`, `serviceId`, `createdAt`, `id`),
    UNIQUE INDEX `service_identity_credentials_token_hash`(`tokenHash`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `federation_providers` (
    `id` VARCHAR(36) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `protocol` VARCHAR(8) NOT NULL,
    `enabled` BOOLEAN NOT NULL,
    `revision` INTEGER NOT NULL,
    `version` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `federation_providers_tenant_id`(`tenantId`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `federation_provider_versions` (
    `tenantId` VARCHAR(191) NOT NULL,
    `providerId` VARCHAR(36) NOT NULL,
    `version` INTEGER NOT NULL,
    `protocol` VARCHAR(8) NOT NULL,
    `issuer` VARCHAR(2048) NOT NULL,
    `configuration` JSON NOT NULL,
    `configurationHash` VARCHAR(64) NOT NULL,
    `credentialsEncrypted` TEXT NOT NULL,
    `sessionSeconds` INTEGER NOT NULL,
    `metadataExpiresAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`tenantId`, `providerId`, `version`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `federation_bindings` (
    `id` VARCHAR(36) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `providerId` VARCHAR(36) NOT NULL,
    `protocol` VARCHAR(8) NOT NULL,
    `subjectHash` VARCHAR(64) NOT NULL,
    `identityEncrypted` TEXT NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `revision` INTEGER NOT NULL,
    `enabled` BOOLEAN NOT NULL,
    `createdAt` DATETIME(3) NOT NULL,
    `revokedAt` DATETIME(3) NULL,

    INDEX `federation_bindings_member`(`tenantId`, `userId`),
    UNIQUE INDEX `federation_bindings_stable_subject`(`tenantId`, `providerId`, `subjectHash`),
    UNIQUE INDEX `federation_bindings_tenant_id`(`tenantId`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `federation_flows` (
    `id` VARCHAR(36) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `providerId` VARCHAR(36) NOT NULL,
    `providerVersion` INTEGER NOT NULL,
    `browserHash` VARCHAR(64) NOT NULL,
    `stateHash` VARCHAR(64) NOT NULL,
    `privateEncrypted` TEXT NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `consumedAt` DATETIME(3) NULL,
    `ticketHash` VARCHAR(64) NULL,
    `ticketExpiresAt` DATETIME(3) NULL,
    `ticketConsumedAt` DATETIME(3) NULL,
    `bindingId` VARCHAR(36) NULL,
    `authenticatedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL,

    INDEX `federation_flows_expiry`(`expiresAt`),
    INDEX `federation_flows_provider`(`tenantId`, `providerId`),
    INDEX `federation_flows_tenant_expiry_idx`(`tenantId`, `expiresAt`, `id`),
    UNIQUE INDEX `federation_flows_ticket`(`ticketHash`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `federation_sessions` (
    `sessionId` VARCHAR(191) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `providerId` VARCHAR(36) NOT NULL,
    `providerVersion` INTEGER NOT NULL,
    `bindingId` VARCHAR(36) NOT NULL,
    `bindingRevision` INTEGER NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,

    INDEX `federation_sessions_provider`(`tenantId`, `providerId`),
    INDEX `federation_sessions_binding`(`tenantId`, `bindingId`),
    INDEX `federation_sessions_expiry_idx`(`tenantId`, `expiresAt`, `sessionId`),
    PRIMARY KEY (`sessionId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `federation_policies` (
    `tenantId` VARCHAR(191) NOT NULL,
    `revision` INTEGER NOT NULL,
    `passwordMode` VARCHAR(20) NOT NULL,
    `maintainers` JSON NOT NULL,

    PRIMARY KEY (`tenantId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `federation_replay` (
    `tenantId` VARCHAR(191) NOT NULL,
    `providerId` VARCHAR(36) NOT NULL,
    `keyHash` VARCHAR(64) NOT NULL,
    `value` VARCHAR(4096) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,

    INDEX `federation_replay_expiry`(`expiresAt`),
    INDEX `federation_replay_tenant_expiry_idx`(`tenantId`, `expiresAt`, `keyHash`),
    PRIMARY KEY (`tenantId`, `keyHash`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `webhook_connections` (
    `id` VARCHAR(36) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `serviceId` VARCHAR(36) NOT NULL,
    `revision` INTEGER NOT NULL,
    `version` INTEGER NOT NULL,
    `enabled` BOOLEAN NOT NULL,
    `direction` VARCHAR(8) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `webhook_connections_outbound_idx`(`tenantId`, `enabled`, `direction`, `id`),
    UNIQUE INDEX `webhook_connections_tenant_id`(`tenantId`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `webhook_connection_versions` (
    `tenantId` VARCHAR(191) NOT NULL,
    `connectionId` VARCHAR(36) NOT NULL,
    `version` INTEGER NOT NULL,
    `definition` JSON NOT NULL,
    `configurationHash` VARCHAR(64) NOT NULL,
    `keyId` VARCHAR(36) NOT NULL,
    `keysEncrypted` TEXT NOT NULL,
    `previousKeyUntil` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`tenantId`, `connectionId`, `version`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `webhook_deliveries` (
    `id` VARCHAR(36) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `connectionId` VARCHAR(36) NOT NULL,
    `targetVersion` INTEGER NOT NULL,
    `eventId` VARCHAR(128) NOT NULL,
    `state` VARCHAR(24) NOT NULL,
    `attempt` INTEGER NOT NULL,
    `claimToken` VARCHAR(36) NULL,
    `leaseUntil` DATETIME(3) NULL,
    `nextAttemptAt` DATETIME(3) NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `payloadHash` VARCHAR(64) NULL,
    `lastStatus` INTEGER NULL,
    `reason` VARCHAR(80) NOT NULL,
    `originalReceiptId` VARCHAR(36) NULL,
    `finishedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL,
    `originalResult` JSON NULL,

    INDEX `webhook_deliveries_due`(`tenantId`, `state`, `nextAttemptAt`, `id`),
    INDEX `webhook_deliveries_event_reference`(`tenantId`, `eventId`),
    INDEX `webhook_deliveries_retention_idx`(`tenantId`, `finishedAt`, `id`),
    UNIQUE INDEX `webhook_deliveries_event_delivery`(`tenantId`, `connectionId`, `targetVersion`, `eventId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `webhook_receipts` (
    `id` VARCHAR(36) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `connectionId` VARCHAR(36) NOT NULL,
    `targetVersion` INTEGER NOT NULL,
    `deliveryId` VARCHAR(36) NOT NULL,
    `eventId` VARCHAR(128) NOT NULL,
    `payloadHash` VARCHAR(64) NOT NULL,
    `envelopeEncrypted` TEXT NOT NULL,
    `originalKey` VARCHAR(191) NOT NULL,
    `state` VARCHAR(24) NOT NULL,
    `dispatchedAt` DATETIME(3) NULL,
    `result` JSON NULL,
    `receivedAt` DATETIME(3) NOT NULL,
    `finishedAt` DATETIME(3) NULL,

    INDEX `webhook_receipts_retention_idx`(`tenantId`, `finishedAt`, `id`),
    UNIQUE INDEX `webhook_receipts_delivery`(`tenantId`, `connectionId`, `deliveryId`),
    UNIQUE INDEX `webhook_receipts_event_acceptance`(`tenantId`, `connectionId`, `eventId`),
    UNIQUE INDEX `webhook_receipts_original_action`(`originalKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `service_identities` ADD CONSTRAINT `service_identities_tenant_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `service_identities` ADD CONSTRAINT `service_identities_owner_fkey` FOREIGN KEY (`tenantId`, `ownerUserId`) REFERENCES `User`(`tenantId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `service_identity_credentials` ADD CONSTRAINT `service_identity_credentials_service_fkey` FOREIGN KEY (`tenantId`, `serviceId`) REFERENCES `service_identities`(`tenantId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `federation_providers` ADD CONSTRAINT `federation_providers_tenant_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `federation_provider_versions` ADD CONSTRAINT `federation_versions_provider_fkey` FOREIGN KEY (`tenantId`, `providerId`) REFERENCES `federation_providers`(`tenantId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `federation_bindings` ADD CONSTRAINT `federation_bindings_provider_fkey` FOREIGN KEY (`tenantId`, `providerId`) REFERENCES `federation_providers`(`tenantId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `federation_bindings` ADD CONSTRAINT `federation_bindings_user_fkey` FOREIGN KEY (`tenantId`, `userId`) REFERENCES `User`(`tenantId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `federation_flows` ADD CONSTRAINT `federation_flows_version_fkey` FOREIGN KEY (`tenantId`, `providerId`, `providerVersion`) REFERENCES `federation_provider_versions`(`tenantId`, `providerId`, `version`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `federation_flows` ADD CONSTRAINT `federation_flows_binding_fkey` FOREIGN KEY (`tenantId`, `bindingId`) REFERENCES `federation_bindings`(`tenantId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `federation_sessions` ADD CONSTRAINT `federation_sessions_auth_fkey` FOREIGN KEY (`sessionId`) REFERENCES `auth_sessions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `federation_sessions` ADD CONSTRAINT `federation_sessions_version_fkey` FOREIGN KEY (`tenantId`, `providerId`, `providerVersion`) REFERENCES `federation_provider_versions`(`tenantId`, `providerId`, `version`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `federation_sessions` ADD CONSTRAINT `federation_sessions_binding_fkey` FOREIGN KEY (`tenantId`, `bindingId`) REFERENCES `federation_bindings`(`tenantId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `federation_policies` ADD CONSTRAINT `federation_policies_tenant_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `federation_replay` ADD CONSTRAINT `federation_replay_provider_fkey` FOREIGN KEY (`tenantId`, `providerId`) REFERENCES `federation_providers`(`tenantId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `webhook_connections` ADD CONSTRAINT `webhook_connections_service_fkey` FOREIGN KEY (`tenantId`, `serviceId`) REFERENCES `service_identities`(`tenantId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `webhook_connection_versions` ADD CONSTRAINT `webhook_versions_connection_fkey` FOREIGN KEY (`tenantId`, `connectionId`) REFERENCES `webhook_connections`(`tenantId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `webhook_deliveries` ADD CONSTRAINT `webhook_deliveries_version_fkey` FOREIGN KEY (`tenantId`, `connectionId`, `targetVersion`) REFERENCES `webhook_connection_versions`(`tenantId`, `connectionId`, `version`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `webhook_deliveries` ADD CONSTRAINT `webhook_deliveries_event_fkey` FOREIGN KEY (`tenantId`, `eventId`) REFERENCES `automation_events`(`tenantId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `webhook_receipts` ADD CONSTRAINT `webhook_receipts_version_fkey` FOREIGN KEY (`tenantId`, `connectionId`, `targetVersion`) REFERENCES `webhook_connection_versions`(`tenantId`, `connectionId`, `version`) ON DELETE RESTRICT ON UPDATE CASCADE;

