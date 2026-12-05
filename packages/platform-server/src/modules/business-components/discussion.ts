/** 对象评论和文件绑定参加者。评论历史只追加，文件激活沿公共原上传事务，下载复核当前对象ACL。 */
import type { CorePrincipal } from "@rental-os/core-contracts";
import { z } from "zod";
import { BusinessComponentsError, BusinessIdSchema } from "@rental-os/core-contracts/business-components";
import { businessCommentInput, BusinessMentionPageInputSchema } from "@rental-os/core-contracts/business-components-http";
import type { FileStorageApplicationTransaction } from "../files/file-storage.application-store";
import type { FileStorageAuthority, FileAssetAuthorityContext } from "../files/file-storage-authority";
import type { FileStorageOwner } from "../files/file-storage.store";
import type { FileStorageApplication } from "../files/file-storage.application";
import type { BusinessComponentsService } from "./service";
import { businessDigest } from "./service";
import type { BusinessMentionReference, BusinessNotificationPort, BusinessTransaction } from "./ports";

export interface BusinessComment { objectId: string; authorId: string; operationId: string; text: string; mentions: string[]; deleted: boolean }
export interface BusinessAttachment { objectId: string; fileAssetId: string; name: string; mimeType: string; size: number; state: "bound" | "unbound" }
export class BusinessDiscussionService<Tx extends FileStorageApplicationTransaction> {
  constructor(private readonly business: BusinessComponentsService<Tx>, private readonly principal: { current(): CorePrincipal },
    private readonly notifications?: BusinessNotificationPort<Tx>, private readonly files?: FileStorageApplication<FileStorageOwner, Tx>) {}
  comments(principal: CorePrincipal, objectId: string) {
    return this.business.run(principal, async context => {
      await this.business.port.get(context.native, context.access, BusinessIdSchema.parse(objectId));
      return context.store.list<BusinessComment>("comment", { objectId, limit: 200 });
    });
  }
  mentions(principal: CorePrincipal) {
    return this.business.run(principal, async context => {
      if (!this.notifications || !this.business.port.canMention) throw new BusinessComponentsError("unavailable", "当前宿主未接入站内提及");
      const references = await this.notifications.references(context.native, { tenantId: context.access.tenantId,
        coreId: this.business.object.coreId, objectType: this.business.object.id, recipientId: context.access.userId });
      return this.currentMentions(context, references);
    });
  }
  mentionPage(principal: CorePrincipal, input: unknown) {
    const parsed = BusinessMentionPageInputSchema.parse(input);
    return this.business.run(principal, async context => {
      if (!this.notifications?.referencePage || !this.business.port.canMention)
        throw new BusinessComponentsError("unavailable", "当前宿主未接入提及分页，请由维护者更新同版参加者");
      const page = await this.notifications.referencePage(context.native, { tenantId: context.access.tenantId,
        coreId: this.business.object.coreId, objectType: this.business.object.id, recipientId: context.access.userId, ...parsed });
      return { items: await this.currentMentions(context, page.items), nextCursor: page.nextCursor };
    });
  }
  private async currentMentions(context: BusinessTransaction<Tx>, references: BusinessMentionReference[]) {
    if (!this.business.port.canMention) throw new BusinessComponentsError("unavailable", "当前宿主未接入站内提及");
    const result = [];
    for (const reference of references) {
      if (reference.recipientId !== context.access.userId) continue;
      try {
        await this.business.port.get(context.native, context.access, reference.objectId);
        const comment = await context.store.get<BusinessComment>("comment", reference.commentId);
        if (!comment || comment.value.deleted || comment.value.objectId !== reference.objectId || comment.revision !== reference.revision
          || !comment.value.mentions.includes(context.access.userId)
          || !await this.business.port.canMention(context.native, context.access, reference.objectId, context.access.userId)) continue;
        result.push({ ...reference, text: comment.value.text, updatedAt: comment.updatedAt });
      } catch (error) {
        if (error instanceof BusinessComponentsError && ["denied", "not_found"].includes(error.code)) continue;
        throw error;
      }
    }
    return result;
  }
  saveComment(principal: CorePrincipal, input: unknown) {
    const parsed = businessCommentInput(this.business.object).parse(input);
    return this.business.run(principal, async context => {
      context.access.require(this.business.object.permissions.comment);
      await this.business.port.get(context.native, context.access, parsed.objectId);
      const previous = await context.store.get<BusinessComment>("comment", parsed.id);
      if (parsed.deleted && !previous) throw new BusinessComponentsError("not_found", "只能删除已有评论");
      if (previous && previous.value.objectId !== parsed.objectId) throw new BusinessComponentsError("not_found", "评论不属于该对象");
      if (previous && previous.ownerId !== context.access.userId) context.access.require(this.business.object.permissions.moderate);
      if (previous?.value.deleted) throw new BusinessComponentsError("conflict", "已删除评论不能恢复或再次编辑");
      if (!previous && (await context.store.list("comment", { objectId: parsed.objectId, limit: 200 })).length >= 200)
        throw new BusinessComponentsError("invalid", "每个对象最多200条评论");
      // 删除只清当前正文和提及引用，旧接收者已撤权不能反过来阻止清理。
      const recipients = parsed.deleted ? [] : [...new Set(parsed.comment.mentions)];
      if (recipients.length && (!this.notifications || !this.business.port.canMention)) throw new BusinessComponentsError("unavailable", "当前宿主未接入受权提及通知");
      for (const recipient of recipients) if (!await this.business.port.canMention!(context.native, context.access, parsed.objectId, recipient))
        throw new BusinessComponentsError("denied", "提及对象无当前记录读取权");
      const result = await context.store.put("comment", { id: parsed.id, ownerId: previous?.ownerId ?? context.access.userId,
        expectedRevision: parsed.expectedRevision, value: { objectId: parsed.objectId, operationId: parsed.operationId, authorId: previous?.value.authorId ?? context.access.userId,
          text: parsed.deleted ? "" : parsed.comment.text, mentions: parsed.deleted ? [] : recipients, deleted: parsed.deleted } });
      if (!parsed.deleted && recipients.length) await this.notifications!.record(context.native, { tenantId: context.access.tenantId,
        coreId: this.business.object.coreId, objectType: this.business.object.id, objectId: parsed.objectId,
        commentId: result.id, revision: result.revision, authorId: result.ownerId, recipients });
      return result;
    });
  }
  commentHistory(principal: CorePrincipal, objectId: string, id: string) {
    return this.business.run(principal, async context => {
      await this.business.port.get(context.native, context.access, objectId);
      const comment = await context.store.get<BusinessComment>("comment", id);
      if (!comment || comment.value.objectId !== objectId) throw new BusinessComponentsError("not_found", "评论不属于该对象");
      if (comment.ownerId !== context.access.userId) context.access.require(this.business.object.permissions.moderate);
      return context.store.history<BusinessComment>("comment", id);
    });
  }
  commentReceipt(principal: CorePrincipal, objectId: string, id: string, operationId: string, revision: number) {
    return this.business.run(principal, async context => {
      await this.business.port.get(context.native, context.access, objectId);
      const current = await context.store.get<BusinessComment>("comment", id);
      if (!current || current.value.objectId !== objectId || current.ownerId !== context.access.userId && !context.access.allows(this.business.object.permissions.moderate))
        return { status: "unavailable" as const, operationId };
      const offset = Math.max(0, current.revision - revision);
      const result = (await context.store.history<BusinessComment>("comment", id, offset)).find(row => row.revision === revision
        && row.value.operationId === operationId && row.actorId === context.access.userId);
      return result ? { status: "recorded" as const, operationId, comment: result } : { status: "unavailable" as const, operationId };
    }, "original_receipt");
  }
  attachments(principal: CorePrincipal, objectId: string) {
    return this.business.run(principal, async context => {
      await this.business.port.get(context.native, context.access, objectId);
      return context.store.list<BusinessAttachment>("attachment", { objectId, limit: 200 });
    });
  }
  private owner(objectId: string, actorUserId?: string): FileStorageOwner { return { businessType: this.business.object.id, businessId: objectId,
    uploadScene: "business-attachment", ...(actorUserId ? { actorUserId } : {}) }; }
  private requireFiles() { if (!this.files) throw new BusinessComponentsError("unavailable", "文件存储尚未在当前宿主配置"); return this.files; }
  async upload(principal: CorePrincipal, input: unknown) {
    if (!this.business.object.attachments) throw new BusinessComponentsError("not_found", "Core未开放新附件上传");
    const parsed = z.object({ objectId: BusinessIdSchema, operationId: BusinessIdSchema, fileName: z.string().min(1).max(160),
      mimeType: z.string().min(1).max(100), sizeBytes: z.number().int().positive().max(20 * 1024 * 1024) }).strict().parse(input);
    await this.business.run(principal, async context => { context.access.require(this.business.object.permissions.attach);
      await this.business.port.get(context.native, context.access, parsed.objectId); });
    return this.requireFiles().createUploadSession(principal.tenantId, { businessModule: this.business.object.coreId,
      businessType: this.business.object.id, businessId: parsed.objectId, fileName: parsed.fileName, mimeType: parsed.mimeType,
      sizeBytes: parsed.sizeBytes, uploadScene: "business-attachment", idempotencyKey: parsed.operationId }, this.owner(parsed.objectId, principal.subjectId));
  }
  uploadReceipt(principal: CorePrincipal, objectId: string, sessionId: string) {
    return this.requireFiles().readUploadReceipt(principal.tenantId, BusinessIdSchema.parse(sessionId), this.owner(BusinessIdSchema.parse(objectId), principal.subjectId));
  }
  async uploadByKey(principal: CorePrincipal, objectId: string, operationId: string) {
    const sessionId = await this.business.run(principal, async context => {
      await this.business.port.get(context.native, context.access, BusinessIdSchema.parse(objectId));
      const session = await context.native.fileUploadSession.findFirst({ where: { tenantId: context.access.tenantId,
        idempotencyKey: BusinessIdSchema.parse(operationId) } });
      return session?.id;
    }, "original_receipt");
    if (!sessionId) throw new BusinessComponentsError("unavailable", "原上传会话尚未确认，保留原键，不重新创建");
    return this.uploadReceipt(principal, objectId, sessionId);
  }
  complete(principal: CorePrincipal, objectId: string, sessionId: string) {
    return this.requireFiles().completeUpload(principal.tenantId, BusinessIdSchema.parse(sessionId), {}, this.owner(BusinessIdSchema.parse(objectId), principal.subjectId));
  }
  download(principal: CorePrincipal, objectId: string, fileAssetId: string) {
    return this.requireFiles().downloadUrl(principal.tenantId, BusinessIdSchema.parse(fileAssetId), this.owner(BusinessIdSchema.parse(objectId)));
  }
  unbind(principal: CorePrincipal, objectId: string, id: string, expectedRevision: number) {
    return this.business.run(principal, async context => {
      context.access.require(this.business.object.permissions.attach);
      await this.business.port.get(context.native, context.access, objectId);
      const attachment = await context.store.get<BusinessAttachment>("attachment", id);
      if (!attachment || attachment.value.objectId !== objectId || attachment.value.state !== "bound") throw new BusinessComponentsError("not_found", "附件绑定不存在");
      return context.store.put("attachment", { id, ownerId: attachment.ownerId, expectedRevision, value: { ...attachment.value, state: "unbound" } });
    });
  }
  async recycle(principal: CorePrincipal, objectId: string, id: string) {
    const asset = await this.business.run(principal, async context => {
      context.access.require(this.business.object.permissions.attach);
      await this.business.port.get(context.native, context.access, objectId);
      const binding = await context.store.get<BusinessAttachment>("attachment", id);
      if (!binding || binding.value.objectId !== objectId || binding.value.state !== "unbound") throw new BusinessComponentsError("denied", "附件未解除绑定");
      const asset = await context.native.fileAsset.findFirst({ where: { id, tenantId: context.access.tenantId } });
      if (!asset || asset.businessModule !== this.business.object.coreId || asset.businessType !== this.business.object.id || asset.businessId !== objectId)
        throw new BusinessComponentsError("not_found", "原附件归属不符");
      return asset;
    });
    // 原清理器区分queued与unknown，后者只HEAD原对象；此入口不替换原DELETE键。
    return this.requireFiles().cleanup.deleteFileAsset(principal.tenantId, asset);
  }
  /** 供受控宿主登记到唯一FileStorageApplication；外部读取开原事务，激活沿已有原事务join。 */
  authority(): FileStorageAuthority<FileStorageOwner, Tx> {
    const run = <T>(transaction: Tx | undefined, work: (context: BusinessTransaction<Tx>) => Promise<T>, purpose: "business" | "original_receipt" = "business") => {
      const principal = this.principal.current();
      return transaction ? this.business.execution.join(transaction, principal, this.business.object, purpose, work) : this.business.run(principal, work, purpose);
    };
    const check = (context: FileAssetAuthorityContext<FileStorageOwner>, tx?: Tx) => run(tx, async current => {
      if (context.tenantId !== current.access.tenantId || !context.asset.businessId) throw new BusinessComponentsError("denied", "附件租户或对象不符");
      await this.business.port.get(current.native, current.access, context.asset.businessId);
      if (context.operation !== "download") current.access.require(this.business.object.permissions.attach);
      if (context.operation === "download") {
        const bound = await current.store.get<BusinessAttachment>("attachment", context.asset.id);
        if (!bound || bound.value.objectId !== context.asset.businessId || bound.value.state !== "bound") throw new BusinessComponentsError("denied", "原文件绑定已撤回");
      }
    }, context.operation === "receipt" ? "original_receipt" : "business");
    return { binding: { businessModule: this.business.object.coreId, businessType: this.business.object.id, uploadScene: "business-attachment" },
      authorityKey: tenantId => businessDigest([tenantId, this.principal.current()]),
      isTenantSharedBinding: () => true,
      assertUpload: (context, tx) => run(tx, async current => {
        if (context.tenantId !== current.access.tenantId) throw new BusinessComponentsError("denied", "附件租户不符");
        current.access.require(this.business.object.permissions.attach);
        await this.business.port.get(current.native, current.access, context.request.businessId);
        if (!this.business.object.attachments) {
          // 原文件应用读收据/续发原PUT也调用此参加者；仅放行可信原会话，不能借通用文件入口新建。
          const request = context.request;
          const session = await current.native.fileUploadSession.findFirst({ where: { tenantId: current.access.tenantId,
            idempotencyKey: request.idempotencyKey.trim() } });
          const asset = session && await current.native.fileAsset.findFirst({ where: { id: session.fileAssetId, tenantId: current.access.tenantId } });
          if (!session || !asset || asset.businessModule !== this.business.object.coreId || asset.businessType !== this.business.object.id
            || asset.businessId !== request.businessId || asset.uploadScene !== "business-attachment" || asset.uploadedBy !== current.access.userId
            || asset.fileName !== request.fileName.trim() || asset.mimeType !== request.mimeType.trim().toLowerCase() || asset.sizeBytes !== request.sizeBytes)
            throw new BusinessComponentsError("denied", "Core已关闭附件，仅可核对本人原上传会话");
        }
      }),
      assertAsset: check,
      afterActivate: (context, tx) => run(tx, async current => {
        await check(context, tx);
        const existing = await current.store.get<BusinessAttachment>("attachment", context.asset.id);
        if (existing) { if (existing.value.state !== "bound") throw new BusinessComponentsError("conflict", "原附件已解除绑定"); return; }
        await current.store.put("attachment", { id: context.asset.id, ownerId: current.access.userId, expectedRevision: 0,
          value: { objectId: context.asset.businessId!, fileAssetId: context.asset.id, name: context.asset.fileName,
            mimeType: context.asset.mimeType, size: context.asset.sizeBytes, state: "bound" } satisfies BusinessAttachment });
      })
    };
  }
}
