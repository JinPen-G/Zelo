/** 原文件应用与Core对象ACL同Native接线；仅调用时读取正式存储配置，不读.env或创建另一Client。
 * 未配置保持unavailable；站内提及只写原通知/作业引用，宿主不安装通用任务执行器。 */
import { FileStorageApplication, type FileStorageOwner } from "@rental-os/platform-server/files";
import { BusinessComponentsError } from "@rental-os/core-contracts/business-components";
import { BusinessDiscussionService, createBusinessNotificationLedger, type BusinessAttachment } from "@rental-os/platform-server/business-components";
import { PlatformOperationLogService } from "@rental-os/platform-server/operation-log";
import type { TenantIntegrationService } from "@rental-os/platform-server/tenant-integration";
import type { TenantIntegrationProvider } from "@rental-os/platform-contracts/tenant-integrations";
import type { PlatformDatabaseClient, PublicDatabaseTransaction } from "@rental-os/platform-api/database";
import type { composeApplication } from "./assembly";

export function composeRecordsDiscussion(core: ReturnType<typeof composeApplication>["core"], database: PlatformDatabaseClient, integrations: TenantIntegrationService) {
  const notifications = createBusinessNotificationLedger<PublicDatabaseTransaction>();
  const authority = new BusinessDiscussionService(core.business, core.principals, notifications).authority();
  const files = new FileStorageApplication<FileStorageOwner, PublicDatabaseTransaction>({
    store: database, allowSimulation: false, excludedUploadScene: undefined,
    isUniqueConflict: error => Boolean(error && typeof error === "object" && "code" in error && error.code === "P2002"),
    transaction: (work, boundary) => core.business.run(core.principals.current(), async context => {
      if (boundary) {
        const asset = boundary.asset;
        if (asset.tenantId !== context.access.tenantId || asset.businessModule !== core.business.object.coreId
          || asset.businessType !== core.business.object.id || asset.uploadScene !== "business-attachment" || !asset.businessId)
          throw new BusinessComponentsError("denied", "文件清理不属于此Core对象");
        context.access.require(core.business.object.permissions.attach);
        await core.business.port.get(context.native, context.access, asset.businessId);
        if (boundary.operation === "pending_delete") {
          const binding = await context.store.get<BusinessAttachment>("attachment", asset.id);
          if (!binding || binding.value.state !== "unbound" || binding.value.objectId !== asset.businessId)
            throw new BusinessComponentsError("denied", "当前附件尚未解除绑定");
        }
      }
      return work(context.native);
    }, boundary?.phase === "result" || boundary?.phase === "observe" ? "original_receipt" : "business"),
    runtimeConfig: (tenantId, provider, options) => integrations.runtimeConfig("file", tenantId, provider as TenantIntegrationProvider | undefined, options),
    assertEnabled: (tx, tenantId, config) => integrations.assertEnabledInTransaction(tx, tenantId, "file", config.provider,
      { configRevision: config.revision, requireLiveTest: false }),
    recordAudit: input => new PlatformOperationLogService(database).record({ ...input, requireSuccess: true })
  }, [authority]);
  return new BusinessDiscussionService(core.business, core.principals, notifications, files);
}
