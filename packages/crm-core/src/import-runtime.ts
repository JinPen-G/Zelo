/** CSV 源沿公共文件应用一次冻结、同事务绑定。外部字节等待不持业务锁，预览落库前再核原文件/配置/主体。 */
import { createHash } from "node:crypto";
import type { CorePrincipal } from "@rental-os/core-contracts";
import type { PlatformCoreTransaction } from "@rental-os/platform-core-host";
import { frozenFileContentHash } from "@rental-os/platform-contracts/file-content-binding";
import { requestFingerprint } from "@rental-os/platform-contracts/request-fingerprint";
import { FileStorageApplication, FileStoragePrimitives, FileStorageRepository, type FileStorageApplicationParticipants,
  type FileStorageApplicationTransaction, type FileStorageAuthority, type StoredFileAsset } from "@rental-os/platform-server/files";
import { ServiceUnavailableException } from "@nestjs/common";
import { CRM_CORE_ID, CrmError, CrmIdSchema } from "./contracts";
import { CompleteCrmAttachmentSchema } from "./attachment-contracts";
import { BeginCrmImportUploadSchema, CRM_IMPORT_FIELDS, CRM_IMPORT_MAX_BYTES, CRM_IMPORT_MAX_ROWS, CRM_IMPORT_SCENE,
  CrmImportOptionsSchema, CrmImportPreviewSchema, CrmImportSourceSchema, CrmImportUploadSessionSchema, PreviewCrmImportSchema,
  type CrmImportSource, type CrmImportCounts } from "./import-contracts";
import { CrmImportBatchService } from "./import-service";
import type { MysqlCrmImportRepository } from "./import-mysql";
import { mapCrmImportCsv, newCrmImportRows, parseCrmImportCsv } from "./import-csv";
import { readCrmImportSources, validateCrmImportRows } from "./import-preview";
type FileTx = PlatformCoreTransaction & FileStorageApplicationTransaction;
type FileOwner = { businessType: "import-batch"; businessId: string; uploadScene: typeof CRM_IMPORT_SCENE; principal: CorePrincipal; actorUserId: string };
type FileConfig = NonNullable<Awaited<ReturnType<FileStorageApplicationParticipants<FileTx>["runtimeConfig"]>>>;
class ImportBytes extends FileStoragePrimitives {
  read(config: FileConfig, asset: StoredFileAsset) { return this.readObjectContent(config, asset.storageKey, asset.mimeType, asset.sizeBytes); }
}
export type CrmImportFiles<Tx extends FileTx> = Omit<FileStorageApplicationParticipants<Tx>, "allowSimulation" | "excludedUploadScene">;
export function createCrmImportRuntime<Tx extends FileTx>(input: { batches: CrmImportBatchService<Tx>; files?: CrmImportFiles<Tx> }) {
  const batches = input.batches;
  const owner = (principal: CorePrincipal, batchId: string): FileOwner => {
    if (principal.audience !== "operator") throw new CrmError("denied", "CSV 上传需要当前租户后台身份");
    return { businessType: "import-batch", businessId: CrmIdSchema.parse(batchId), uploadScene: CRM_IMPORT_SCENE, principal, actorUserId: principal.subjectId };
  };
  const requireOwner = (tenantId: string, current: FileOwner | undefined, target: { businessModule: string; businessType: string;
    businessId: string | null; uploadScene: string; mimeType: string; sizeBytes: number; fileName: string; uploadedBy?: string | null }) => {
    if (!current || current.principal.tenantId !== tenantId || current.principal.audience !== "operator" || target.businessModule !== CRM_CORE_ID
      || target.businessType !== "import-batch" || target.businessId !== current.businessId || target.uploadScene !== CRM_IMPORT_SCENE
      || current.uploadScene !== CRM_IMPORT_SCENE || current.actorUserId !== current.principal.subjectId
      || target.uploadedBy !== undefined && target.uploadedBy !== current.actorUserId)
      throw new CrmError("not_found", "CSV 文件不在当前本人批次范围");
    BeginCrmImportUploadSchema.parse({ operationId: "validate", mimeType: target.mimeType, fileName: target.fileName, sizeBytes: target.sizeBytes });
    if (!/\.csv$/iu.test(target.fileName)) throw new CrmError("state_conflict", "导入源文件须使用 .csv 扩展名"); return current;
  };
  const within = <T>(who: FileOwner, work: (tx: Tx, store: MysqlCrmImportRepository<Tx>) => Promise<T>, tx?: Tx) => tx
    ? batches.within(tx, who.principal, work) : batches.run(who.principal, work);
  const checkedSource = async (tx: Tx, store: MysqlCrmImportRepository<Tx>, who: FileOwner, fileId: string, currentOnly: boolean) => {
    const batch = await store.batch(who.businessId), source = await store.source(batch.id, fileId);
    if (currentOnly && requestFingerprint(source) !== requestFingerprint(batch.source)) throw new CrmError("revision_conflict", "批次当前 CSV 已变化，请重新读取");
    const asset = await tx.fileAsset.findFirst({ where: { id: fileId, tenantId: store.tenantId, status: "active" } });
    if (!asset || asset.id !== fileId || asset.tenantId !== store.tenantId || asset.status !== "active") throw new CrmError("not_found", "原 CSV 文件不可读取");
    requireOwner(store.tenantId, who, asset);
    if (asset.mimeType !== source.mimeType || asset.sizeBytes !== source.sizeBytes || asset.fileName !== source.fileName || frozenFileContentHash(asset) !== source.contentHash)
      throw new CrmError("state_conflict", "CSV 冻结事实与原文件不一致"); return { batch, source, asset };
  };
  const authority: FileStorageAuthority<FileOwner, Tx> = {
    binding: { businessModule: CRM_CORE_ID, businessType: "import-batch", uploadScene: CRM_IMPORT_SCENE },
    authorityKey: () => { throw new Error("CRM imports never issue source download URLs"); }, isTenantSharedBinding: () => true,
    assertUpload: ({ tenantId, request, owner: current }, tx) => {
      const who = requireOwner(tenantId, current, request); return within(who, async (_tx, store) => { await store.batch(who.businessId); }, tx);
    },
    assertAsset: ({ tenantId, asset, owner: current, operation }, tx) => {
      const who = requireOwner(tenantId, current, asset);
      if (operation !== "receipt" && operation !== "complete") throw new CrmError("denied", "CSV 源只供原上传核对与受权预览");
      return within(who, async (transaction, store) => { await store.batch(who.businessId);
        if (asset.status === "active") await checkedSource(transaction, store, who, asset.id, false); }, tx);
    },
    afterActivate: async ({ tenantId, asset, owner: current, contentHash, session }, tx) => {
      const who = requireOwner(tenantId, current, asset);
      if (!contentHash || frozenFileContentHash(asset) !== contentHash) throw new CrmError("state_conflict", "CSV 未取得真实字节冻结依据");
      await within(who, async (_tx, store) => {
        const previous = await store.batch(who.businessId), now = batches.clock().toISOString();
        const source = CrmImportSourceSchema.parse({ fileAssetId: asset.id, fileName: asset.fileName, mimeType: asset.mimeType, sizeBytes: asset.sizeBytes,
          contentHash, attachedAt: now });
        await store.addSource(previous.id, source);
        const next = { ...previous, revision: previous.revision + 1, state: "draft" as const, source, preview: undefined, updatedAt: now };
        await store.update(previous, next); await batches.recordSource(tx, store, next, session.id);
      }, tx);
    }
  };
  const files = input.files && new FileStorageApplication({ ...input.files, allowSimulation: false, excludedUploadScene: undefined }, [authority]);
  const repository = input.files && new FileStorageRepository(input.files.store), reader = new ImportBytes(); let reads = 0;
  const requireFiles = () => { if (!files || !input.files || !repository) throw new ServiceUnavailableException("当前宿主尚未装配真实 CSV 文件能力");
    return { files, participants: input.files, repository }; };
  const projectSession = (value: Awaited<ReturnType<NonNullable<typeof files>["readUploadReceipt"]>>) => CrmImportUploadSessionSchema.parse({
    sessionId: value.sessionId, fileAssetId: value.fileAssetId, status: value.status, expiresAt: value.expiresAt,
    uploadUrl: value.uploadUrl, uploadHeaders: value.uploadHeaders });
  const load = async <T>(principal: CorePrincipal, batchId: string, fileId: string,
    work: (tx: Tx, store: MysqlCrmImportRepository<Tx>, original: Awaited<ReturnType<typeof checkedSource>>, bytes: Buffer) => Promise<T>) => {
    const { participants } = requireFiles(), who = owner(principal, batchId);
    if (reads >= 2) throw new ServiceUnavailableException("CSV 读取繁忙，请稍后重试"); ++reads;
    try {
      const original = await batches.run(principal, (tx, store) => checkedSource(tx, store, who, fileId, true));
      const config = await participants.runtimeConfig(principal.tenantId, original.asset.storageProvider);
      if (!config || frozenFileContentHash(original.asset, config) !== original.source.contentHash) throw new ServiceUnavailableException("原 CSV 存储配置不可用");
      let bytes: Buffer; try { bytes = await reader.read(config, original.asset); } catch { throw new ServiceUnavailableException("暂时无法取得原 CSV 字节"); }
      if (bytes.byteLength !== original.source.sizeBytes || createHash("sha256").update(bytes).digest("hex") !== original.source.contentHash)
        throw new CrmError("state_conflict", "原 CSV 实际字节长度或摘要不一致");
      return batches.run(principal, async (tx, store) => {
        await participants.assertEnabled(tx, principal.tenantId, config);
        const current = await checkedSource(tx, store, who, fileId, true);
        if (current.batch.revision !== original.batch.revision || requestFingerprint(current.source) !== requestFingerprint(original.source)
          || current.asset.storageKey !== original.asset.storageKey || current.asset.updatedAt.getTime() !== original.asset.updatedAt.getTime()
          || frozenFileContentHash(current.asset, config) !== original.source.contentHash) throw new CrmError("revision_conflict", "读取期间批次或原文件依据已变化");
        return work(tx, store, current, bytes);
      });
    } finally { --reads; }
  };
  return {
    create: (principal: CorePrincipal, value: unknown) => batches.create(principal, value),
    read: (principal: CorePrincipal, id: string) => batches.read(principal, id),
    list: (principal: CorePrincipal, value: unknown) => batches.list(principal, value),
    rows: (principal: CorePrincipal, id: string, value: unknown) => batches.rows(principal, id, value),
    receipt: (principal: CorePrincipal, id: string) => batches.receipt(principal, id),
    async options(principal: CorePrincipal) {
      let available = false;
      if (input.files) { try { available = Boolean(await input.files.runtimeConfig(principal.tenantId)); } catch { /* 配置故障只使文件能力不可用，不伪造成功。 */ } }
      return batches.run(principal, async (tx, _store, access) => CrmImportOptionsSchema.parse({ fileAvailable: available, executionAvailable: false,
        maxBytes: CRM_IMPORT_MAX_BYTES, maxRows: CRM_IMPORT_MAX_ROWS, templateVersion: 1, mappingVersion: 1, fields: CRM_IMPORT_FIELDS,
        defaultMapping: CRM_IMPORT_FIELDS.map(field => ({ field, column: field })), templateCsv: CRM_IMPORT_FIELDS.join(",") + "\r\n",
        sources: await readCrmImportSources(tx, access.tenantId), canRead: access.canRead, canCreate: access.canCreate }));
    },
    async begin(principal: CorePrincipal, batchId: string, value: unknown) {
      const { operationId, ...metadata } = BeginCrmImportUploadSchema.parse(value), who = owner(principal, batchId), runtime = requireFiles();
      return projectSession(await runtime.files.createUploadSession(principal.tenantId, { ...metadata, businessModule: CRM_CORE_ID, businessType: who.businessType,
        businessId: who.businessId, uploadScene: CRM_IMPORT_SCENE, idempotencyKey: `crm-import:${operationId}` }, who));
    },
    async uploadReceipt(principal: CorePrincipal, batchId: string, sessionId: string) {
      return projectSession(await requireFiles().files.readUploadReceipt(principal.tenantId, CrmIdSchema.parse(sessionId), owner(principal, batchId)));
    },
    async uploadOperation(principal: CorePrincipal, batchId: string, operationId: string) {
      const runtime = requireFiles(), who = owner(principal, batchId); CrmIdSchema.parse(operationId);
      await batches.run(principal, async (_tx, store) => { await store.batch(batchId); });
      const session = await runtime.repository.findUploadSession(principal.tenantId, { idempotencyKey: `crm-import:${operationId}` });
      if (!session) throw new CrmError("not_found", "原 CSV 上传会话尚不可核对");
      return projectSession(await runtime.files.readUploadReceipt(principal.tenantId, session.id, who));
    },
    async complete(principal: CorePrincipal, batchId: string, sessionId: string, value: unknown) {
      const who = owner(principal, batchId), asset = await requireFiles().files.completeUpload(principal.tenantId, CrmIdSchema.parse(sessionId),
        CompleteCrmAttachmentSchema.parse(value), who);
      return batches.run(principal, async (tx, store) => (await checkedSource(tx, store, who, asset.id, false)).source);
    },
    async columns(principal: CorePrincipal, batchId: string) {
      const batch = await batches.read(principal, batchId); if (!batch.source) throw new CrmError("state_conflict", "请先将 CSV 冻结到原批次");
      return load(principal, batchId, batch.source.fileAssetId, async (_tx, _store, current, bytes) => ({
        fileAssetId: current.source.fileAssetId, contentHash: current.source.contentHash, headers: parseCrmImportCsv(bytes).headers }));
    },
    async preview(principal: CorePrincipal, batchId: string, value: unknown) {
      CrmIdSchema.parse(batchId); const command = PreviewCrmImportSchema.parse(value);
      command.mapping.sort((left, right) => CRM_IMPORT_FIELDS.indexOf(left.field) - CRM_IMPORT_FIELDS.indexOf(right.field));
      const fingerprint = requestFingerprint([principal.tenantId, principal.subjectId, "import.preview", batchId, command]);
      const old = await batches.run(principal, (tx, store) => batches.previous(store, command.operationId, fingerprint)); if (old) return old;
      // 相同原操作的回读先于存储读取；网络失应答不能迫使重冻或另造批次。
      return load(principal, batchId, command.fileAssetId, async (tx, store, current, bytes) => {
        const previous = await batches.previous(store, command.operationId, fingerprint); if (previous) return previous;
        if (current.batch.revision !== command.expectedRevision || current.source.contentHash !== command.contentHash)
          throw new CrmError("revision_conflict", "原批次、文件摘要或预览修订已变化");
        const mapped = mapCrmImportCsv(parseCrmImportCsv(bytes), command.mapping), mappingHash = requestFingerprint([command.templateVersion, command.mappingVersion, mapped.mapping]);
        // 沿本次原授权再次取实际领域资格，提交前仍由外层租约复验。
        return batches.within(tx, principal, async (_sameTx, _sameStore, access) => {
          const rows = await validateCrmImportRows(tx, access, newCrmImportRows(batchId, command.contentHash, mappingHash, mapped.rows), mapped.rows);
          for (const [index, row] of rows.entries()) row.fingerprint = requestFingerprint({ batchId, sourceHash: command.contentHash, mappingHash,
            rowNumber: row.rowNumber, rowKey: row.rowKey ?? null, intent: row.intent ?? mapped.rows[index] });
          const counts: CrmImportCounts = { pending: 0, processing: 0, committed: 0, rejected: 0, dependency_unmet: 0, unknown: 0, cancelled: 0 };
          for (const row of rows) ++counts[row.state];
          const now = batches.clock().toISOString(), preview = CrmImportPreviewSchema.parse({ id: command.operationId, fileAssetId: command.fileAssetId,
            contentHash: command.contentHash, templateVersion: 1, mappingVersion: 1, mapping: mapped.mapping, mappingHash, rowCount: rows.length, counts, createdAt: now });
          await store.savePreview(batchId, preview, rows);
          await store.update(current.batch, { ...current.batch, state: "validated", revision: current.batch.revision + 1, preview, updatedAt: now });
          return batches.record(tx, store, { operationId: command.operationId, action: "previewed", batchId, revision: current.batch.revision + 1, previewId: preview.id }, fingerprint);
        });
      });
    }
  };
}
export type CrmImportRuntime = ReturnType<typeof createCrmImportRuntime<FileTx>>;
