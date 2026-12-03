/** 合并预览、原请求和审计同事务；重复请求只回原预览号。旧观察失权或变化后不释放缓存正文。 */
import { randomUUID } from "node:crypto";
import type { CorePrincipal } from "@rental-os/core-contracts";
import type { CoreHostSqlClient, CoreHostSqlTransaction } from "@rental-os/core-host/mysql";
import { requestFingerprint } from "@rental-os/platform-contracts/request-fingerprint";
import { CrmError, CrmIdSchema } from "./contracts";
import { CRM_CUSTOMER_MERGE_PREVIEW_AGE_MS, PrepareCrmCustomerMergeSchema, CrmCustomerMergePreviewSchema,
  type CrmCustomerMergePreview, type CrmCustomerMergeReceipt, type CrmCustomerMergeReceiptLookup, type CrmStoredCustomerMergePreview } from "./customer-merge-contracts";
import { MysqlCrmCustomerMergeRepository } from "./customer-merge-mysql";
import type { CrmCustomerMergeAuthorize, CrmCustomerMergePurpose } from "./customer-merge-platform";
export interface CrmCustomerMergeApplication {
  prepare(principal: CorePrincipal, value: unknown): Promise<CrmCustomerMergeReceipt>;
  read(principal: CorePrincipal, id: string): Promise<CrmCustomerMergePreview>;
  receipt(principal: CorePrincipal, id: string): Promise<CrmCustomerMergeReceiptLookup>;
}
export class CrmCustomerMergeService<Tx extends CoreHostSqlTransaction> implements CrmCustomerMergeApplication {
  constructor(private readonly input: { database: CoreHostSqlClient<Tx>; authorize: CrmCustomerMergeAuthorize<Tx>;
    audit(tx: Tx, preview: CrmStoredCustomerMergePreview): Promise<void> },
    private readonly clock: () => Date = () => new Date(), private readonly id: () => string = randomUUID) {}
  private run<T>(principal: CorePrincipal, purpose: CrmCustomerMergePurpose,
    work: (tx: Tx, store: MysqlCrmCustomerMergeRepository<Tx>, access: Awaited<ReturnType<CrmCustomerMergeAuthorize<Tx>>>) => Promise<T>) {
    return this.input.database.$transaction(async tx => {
      const access = await this.input.authorize(tx, principal, purpose);
      if (access.tenantId !== principal.tenantId || access.userId !== principal.subjectId) throw new CrmError("denied", "合并预览事务主体不一致");
      const result = await work(tx, new MysqlCrmCustomerMergeRepository(tx, access.tenantId, access.userId), access);
      await access.revalidate(); return result;
    }, { isolationLevel: "ReadCommitted" });
  }
  prepare(principal: CorePrincipal, input: unknown): Promise<CrmCustomerMergeReceipt> {
    const command = PrepareCrmCustomerMergeSchema.parse(input);
    if (command.sourceId === command.targetId) throw new CrmError("state_conflict", "请选择另一条已核明为同一主体的客户");
    const fingerprint = requestFingerprint([principal.tenantId, principal.subjectId, "customer.merge-preview", command]);
    return this.run(principal, "business", async (tx, store, access) => {
      const previous = await store.original(command.operationId);
      if (previous) {
        if (previous.actorId !== access.userId || previous.fingerprint !== fingerprint) throw new CrmError("operation_conflict", "原请求号已用于其他合并预览");
        const preview = await store.preview(previous.previewId);
        if (preview.operationId !== command.operationId || preview.fingerprint !== fingerprint) throw new CrmError("state_conflict", "原合并预览和请求不一致");
        await store.customers(command.sourceId, command.targetId); return previous.receipt;
      }
      const snapshot = await store.observe(command.sourceId, command.targetId, access);
      if (snapshot.source.revision !== command.sourceRevision || snapshot.target.revision !== command.targetRevision)
        throw new CrmError("revision_conflict", "客户资料或归属已变化，请重新读取两条记录");
      const created = this.clock(), preview: CrmStoredCustomerMergePreview = { id: CrmIdSchema.parse(this.id()), tenantId: access.tenantId,
        actorId: access.userId, operationId: command.operationId, fingerprint, createdAt: created.toISOString(),
        expiresAt: new Date(created.getTime() + CRM_CUSTOMER_MERGE_PREVIEW_AGE_MS).toISOString(), reason: command.reason, snapshot };
      const receipt: CrmCustomerMergeReceipt = { operationId: command.operationId, previewId: preview.id, action: "preview_prepared" };
      await store.create(preview, receipt); await this.input.audit(tx, preview);
      const final = await store.observe(command.sourceId, command.targetId, access);
      if (final.observationHash !== snapshot.observationHash) throw new CrmError("revision_conflict", "合并预览保存前引用已变化");
      return receipt;
    });
  }
  read(principal: CorePrincipal, id: string): Promise<CrmCustomerMergePreview> {
    CrmIdSchema.parse(id);
    return this.run(principal, "business", async (_tx, store, access) => {
      const original = await store.preview(id), minimal = { id, createdAt: original.createdAt, expiresAt: original.expiresAt, commitAvailable: false as const };
      if (Date.parse(original.expiresAt) <= this.clock().getTime()) return CrmCustomerMergePreviewSchema.parse({ ...minimal, status: "expired" });
      if (original.snapshot.authorization !== access.authorization) return CrmCustomerMergePreviewSchema.parse({ ...minimal, status: "restricted" });
      let observed;
      try { observed = await store.observe(original.snapshot.source.id, original.snapshot.target.id, access); }
      catch (error) {
        if (error instanceof CrmError && (error.code === "denied" || error.code === "not_found")) return CrmCustomerMergePreviewSchema.parse({ ...minimal, status: "restricted" });
        throw error;
      }
      if (observed.observationHash !== original.snapshot.observationHash) return CrmCustomerMergePreviewSchema.parse({ ...minimal, status: "stale" });
      await access.revalidate();
      const final = await store.observe(observed.source.id, observed.target.id, access);
      if (final.observationHash !== observed.observationHash) throw new CrmError("revision_conflict", "合并预览释放前引用已变化");
      if (Date.parse(original.expiresAt) <= this.clock().getTime()) return CrmCustomerMergePreviewSchema.parse({ ...minimal, status: "expired" });
      return CrmCustomerMergePreviewSchema.parse({ ...minimal, status: observed.blockers.length ? "blocked" : "current",
        source: observed.source, target: observed.target, reason: original.reason, conflicts: observed.conflicts, blockers: observed.blockers,
        references: observed.references.map(({ contentHash: _hash, ...reference }) => reference) });
    });
  }
  receipt(principal: CorePrincipal, operationId: string): Promise<CrmCustomerMergeReceiptLookup> {
    CrmIdSchema.parse(operationId);
    return this.run(principal, "original_receipt", async (_tx, store, access) => {
      const original = await store.original(operationId);
      if (!original || original.actorId !== access.userId) return { status: "unavailable" };
      const preview = await store.preview(original.previewId);
      if (preview.operationId !== operationId || preview.fingerprint !== original.fingerprint) throw new CrmError("state_conflict", "原合并预览和收据不一致");
      try { await store.customers(preview.snapshot.source.id, preview.snapshot.target.id); }
      catch (error) { if (error instanceof CrmError && (error.code === "denied" || error.code === "not_found")) return { status: "unavailable" }; throw error; }
      return { status: "recorded", receipt: original.receipt };
    });
  }
}
