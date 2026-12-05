/** 原FileLedgerApplication的逐文件读取过滤，不另建台账；候选摘要不能自己授予可读权。 */
import type { FileAssetSummary } from "@rental-os/platform-contracts/files";
import type { FileLedgerAuthority, FileStorageAuthority } from "@rental-os/platform-server/files";
import { MultimodalError } from "../contracts";
import { ATTACHMENT_BINDINGS, AttachmentId } from "./contracts";
import type { AttachmentContexts, AttachmentFiles, AttachmentOwner } from "./ports";
import { attachmentDenied, attachmentSnapshot, attachmentTarget, currentAttachmentActor, inspectAttachmentIn } from "./shared";
export function createAttachmentLedgerAuthority<Native>(contexts: AttachmentContexts<Native>, files: AttachmentFiles<Native>,
  authorities: readonly FileStorageAuthority<AttachmentOwner, Native>[]): FileLedgerAuthority {
  return { authorityKey: tenantId => contexts.authorityKey(tenantId),
    async filterReadable(tenantId, candidates) {
      return contexts.withActor(undefined, false, async context => {
        currentAttachmentActor(context); if (context.tenantId !== tenantId) return attachmentDenied();
        const key = contexts.authorityKey(tenantId), result: FileAssetSummary[] = [], seen = new Set<string>();
        for (const candidate of candidates) {
          if (candidate.businessModule !== "multimodal" || !AttachmentId.safeParse(candidate.id).success || seen.has(candidate.id)) continue;
          seen.add(candidate.id);
          try {
            const { asset } = await inspectAttachmentIn(files, context, candidate.id, async asset => {
              const target = attachmentTarget(asset), binding = ATTACHMENT_BINDINGS[target.scene];
              const authority = authorities.find(value => attachmentSnapshot(value.binding) === attachmentSnapshot(binding));
              if (!authority) return attachmentDenied();
              await authority.assertAsset({ tenantId, asset, operation: "receipt", owner: context.selection }, context.native);
            });
            result.push({ id: asset.id, businessModule: asset.businessModule, businessType: asset.businessType, businessId: asset.businessId ?? undefined,
              fileName: asset.fileName, fileExt: asset.fileExt ?? undefined, mimeType: asset.mimeType, sizeBytes: asset.sizeBytes, storageProvider: asset.storageProvider,
              uploadScene: asset.uploadScene, status: asset.status, uploadedBy: asset.uploadedBy ?? undefined, createdAt: asset.createdAt.toISOString() });
          } catch (error) {
            if (!(error instanceof MultimodalError) || !["denied", "not_found"].includes(error.code)) throw error;
          }
        }
        if (contexts.authorityKey(tenantId) !== key) return attachmentDenied("文件列表读取期间授权范围已变化");
        return result;
      });
    }
  };
}
