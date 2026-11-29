-- 公共商业运营：只追加目录/原操作账与原订阅绑定；不修改前16份SQL或历史订阅。

CREATE TABLE `commerce_plan_versions` (
  `id` VARCHAR(191) NOT NULL,
  `planCode` VARCHAR(64) NOT NULL,
  `version` INTEGER NOT NULL,
  `name` VARCHAR(80) NOT NULL,
  `policy` JSON NOT NULL,
  `policyDigest` CHAR(64) NOT NULL,
  `publishedBy` VARCHAR(191) NOT NULL,
  `publishedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `retiredAt` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `commerce_plan_code_version_key` (`planCode`, `version`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `commerce_operator_configs` (
  `id` VARCHAR(191) NOT NULL,
  `version` INTEGER NOT NULL,
  `active` BOOLEAN NOT NULL DEFAULT FALSE,
  `selfService` BOOLEAN NOT NULL DEFAULT FALSE,
  `settings` JSON NOT NULL,
  `sealedCredentials` TEXT NOT NULL,
  `createdBy` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `commerce_config_version_key` (`version`),
  INDEX `commerce_config_active_idx` (`active`, `version`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `commerce_onboardings` (
  `id` VARCHAR(191) NOT NULL,
  `operationKey` VARCHAR(80) NOT NULL,
  `requestHash` CHAR(64) NOT NULL,
  `recoveryHash` CHAR(64) NOT NULL,
  `tokenHash` CHAR(64) NOT NULL,
  `verificationCiphertext` TEXT NULL,
  `email` VARCHAR(191) NOT NULL,
  `tenantCode` VARCHAR(64) NOT NULL,
  `tenantName` VARCHAR(120) NOT NULL,
  `displayName` VARCHAR(100) NOT NULL,
  `planVersionId` VARCHAR(191) NOT NULL,
  `configId` VARCHAR(191) NOT NULL,
  `state` VARCHAR(32) NOT NULL,
  `delivery` VARCHAR(32) NOT NULL,
  `expiresAt` DATETIME(3) NOT NULL,
  `verifiedAt` DATETIME(3) NULL,
  `completedAt` DATETIME(3) NULL,
  `tenantId` VARCHAR(191) NULL,
  `userId` VARCHAR(191) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `commerce_onboarding_operation_key` (`operationKey`),
  UNIQUE INDEX `commerce_onboarding_token_key` (`tokenHash`),
  INDEX `commerce_onboarding_tenant_code_idx` (`tenantCode`, `state`, `expiresAt`),
  INDEX `commerce_onboarding_expiry_idx` (`state`, `expiresAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `commerce_invoices` (
  `id` VARCHAR(191) NOT NULL,
  `tenantId` VARCHAR(191) NOT NULL,
  `operationKey` VARCHAR(80) NOT NULL,
  `requestHash` CHAR(64) NOT NULL,
  `planVersionId` VARCHAR(191) NULL,
  `quote` JSON NOT NULL,
  `amountMinor` BIGINT NOT NULL,
  `currency` CHAR(3) NOT NULL,
  `state` VARCHAR(32) NOT NULL,
  `createdBy` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `paidAt` DATETIME(3) NULL,
  `appliedAt` DATETIME(3) NULL,
  `subscriptionEventId` VARCHAR(191) NULL,
  `resolution` JSON NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `commerce_invoice_operation_key` (`tenantId`, `operationKey`),
  UNIQUE INDEX `commerce_invoice_tenant_id_key` (`tenantId`, `id`),
  INDEX `commerce_invoice_tenant_idx` (`tenantId`, `createdAt`, `id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `commerce_payments` (
  `id` VARCHAR(191) NOT NULL,
  `tenantId` VARCHAR(191) NOT NULL,
  `invoiceId` VARCHAR(191) NOT NULL,
  `operationKey` VARCHAR(80) NOT NULL,
  `requestHash` CHAR(64) NOT NULL,
  `method` VARCHAR(32) NOT NULL,
  `configId` VARCHAR(191) NULL,
  `providerObjectId` VARCHAR(191) NULL,
  `providerChargeId` VARCHAR(191) NULL,
  `externalReference` VARCHAR(191) NULL,
  `amountMinor` BIGINT NOT NULL,
  `currency` CHAR(3) NOT NULL,
  `state` VARCHAR(32) NOT NULL,
  `checkoutUrl` VARCHAR(2048) NULL,
  `reason` VARCHAR(512) NULL,
  `createdBy` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `dispatchedAt` DATETIME(3) NULL,
  `confirmedAt` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `commerce_payment_operation_key` (`tenantId`, `operationKey`),
  UNIQUE INDEX `commerce_payment_provider_key` (`configId`, `providerObjectId`),
  UNIQUE INDEX `commerce_payment_manual_reference_key` (`method`, `externalReference`),
  UNIQUE INDEX `commerce_payment_tenant_id_key` (`tenantId`, `id`),
  INDEX `commerce_payment_invoice_idx` (`tenantId`, `invoiceId`, `createdAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `commerce_refunds` (
  `id` VARCHAR(191) NOT NULL,
  `tenantId` VARCHAR(191) NOT NULL,
  `paymentId` VARCHAR(191) NOT NULL,
  `operationKey` VARCHAR(80) NOT NULL,
  `requestHash` CHAR(64) NOT NULL,
  `providerObjectId` VARCHAR(191) NULL,
  `manualReference` VARCHAR(191) NULL,
  `amountMinor` BIGINT NOT NULL,
  `currency` CHAR(3) NOT NULL,
  `state` VARCHAR(32) NOT NULL,
  `reason` VARCHAR(512) NOT NULL,
  `policyVersion` VARCHAR(64) NOT NULL,
  `createdBy` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `dispatchedAt` DATETIME(3) NULL,
  `confirmedAt` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `commerce_refund_manual_reference_key` (`manualReference`),
  UNIQUE INDEX `commerce_refund_operation_key` (`tenantId`, `operationKey`),
  INDEX `commerce_refund_payment_idx` (`tenantId`, `paymentId`, `createdAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `commerce_webhook_receipts` (
  `configId` VARCHAR(191) NOT NULL,
  `eventId` VARCHAR(191) NOT NULL,
  `bodyDigest` CHAR(64) NOT NULL,
  `objectId` VARCHAR(191) NOT NULL,
  `state` VARCHAR(32) NOT NULL,
  `receivedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `processedAt` DATETIME(3) NULL,
  PRIMARY KEY (`configId`, `eventId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `commerce_usage_periods` (
  `tenantId` VARCHAR(191) NOT NULL,
  `meterCode` VARCHAR(96) NOT NULL,
  `periodStart` DATETIME(3) NOT NULL,
  `periodEnd` DATETIME(3) NOT NULL,
  `planVersionId` VARCHAR(191) NOT NULL,
  `used` BIGINT NOT NULL DEFAULT 0,
  `closedAt` DATETIME(3) NULL,
  PRIMARY KEY (`tenantId`, `meterCode`, `periodStart`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `commerce_usage_entries` (
  `tenantId` VARCHAR(191) NOT NULL,
  `meterCode` VARCHAR(96) NOT NULL,
  `sourceId` VARCHAR(191) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `quantity` BIGINT NOT NULL,
  `appliedQuantity` BIGINT NOT NULL,
  `planVersionId` VARCHAR(191) NOT NULL,
  `reason` VARCHAR(512) NULL,
  `occurredAt` DATETIME(3) NOT NULL,
  `periodStart` DATETIME(3) NOT NULL,
  `adjustmentOf` VARCHAR(191) NULL,
  `recordedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`tenantId`, `meterCode`, `sourceId`),
  INDEX `commerce_usage_entry_period_idx` (`tenantId`, `meterCode`, `periodStart`),
  INDEX `commerce_usage_entry_adjustment_idx` (`tenantId`, `meterCode`, `adjustmentOf`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `commerce_service_occupancies` (
  `tenantId` VARCHAR(191) NOT NULL,
  `source` VARCHAR(64) NOT NULL,
  `subjectId` VARCHAR(191) NOT NULL,
  `active` BOOLEAN NOT NULL DEFAULT TRUE,
  `acquiredAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `releasedAt` DATETIME(3) NULL,
  PRIMARY KEY (`tenantId`, `source`, `subjectId`),
  INDEX `commerce_service_occupancy_active_idx` (`tenantId`, `active`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `tenant_subscriptions` ADD COLUMN `commercePlanVersionId` VARCHAR(191) NULL, ADD COLUMN `cancelAtPeriodEnd` BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE `tenant_subscription_segments` ADD COLUMN `commercePlanVersionId` VARCHAR(191) NULL, ADD COLUMN `cancelAtPeriodEnd` BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE `commerce_onboardings` ADD CONSTRAINT `commerce_onboarding_plan_fkey` FOREIGN KEY (`planVersionId`) REFERENCES `commerce_plan_versions` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `commerce_onboardings` ADD CONSTRAINT `commerce_onboarding_config_fkey` FOREIGN KEY (`configId`) REFERENCES `commerce_operator_configs` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `commerce_onboardings` ADD CONSTRAINT `commerce_onboarding_tenant_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `commerce_invoices` ADD CONSTRAINT `commerce_invoice_tenant_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `commerce_invoices` ADD CONSTRAINT `commerce_invoice_plan_fkey` FOREIGN KEY (`planVersionId`) REFERENCES `commerce_plan_versions` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `commerce_payments` ADD CONSTRAINT `commerce_payment_tenant_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `commerce_payments` ADD CONSTRAINT `commerce_payment_invoice_fkey` FOREIGN KEY (`tenantId`, `invoiceId`) REFERENCES `commerce_invoices` (`tenantId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `commerce_payments` ADD CONSTRAINT `commerce_payment_config_fkey` FOREIGN KEY (`configId`) REFERENCES `commerce_operator_configs` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `commerce_refunds` ADD CONSTRAINT `commerce_refund_tenant_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `commerce_refunds` ADD CONSTRAINT `commerce_refund_payment_fkey` FOREIGN KEY (`tenantId`, `paymentId`) REFERENCES `commerce_payments` (`tenantId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `commerce_webhook_receipts` ADD CONSTRAINT `commerce_webhook_config_fkey` FOREIGN KEY (`configId`) REFERENCES `commerce_operator_configs` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `commerce_usage_periods` ADD CONSTRAINT `commerce_usage_period_tenant_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `commerce_usage_periods` ADD CONSTRAINT `commerce_usage_period_plan_fkey` FOREIGN KEY (`planVersionId`) REFERENCES `commerce_plan_versions` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `commerce_usage_entries` ADD CONSTRAINT `commerce_usage_entry_tenant_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `commerce_usage_entries` ADD CONSTRAINT `commerce_usage_entry_plan_fkey` FOREIGN KEY (`planVersionId`) REFERENCES `commerce_plan_versions` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `commerce_service_occupancies` ADD CONSTRAINT `commerce_service_occupancy_tenant_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `tenant_subscriptions` ADD CONSTRAINT `tenant_subscription_commerce_plan_fkey` FOREIGN KEY (`commercePlanVersionId`) REFERENCES `commerce_plan_versions` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `tenant_subscription_segments` ADD CONSTRAINT `subscription_segment_commerce_plan_fkey` FOREIGN KEY (`commercePlanVersionId`) REFERENCES `commerce_plan_versions` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
