/** 同一公共文件应用负责上传/冻结。本Core只核固定用途和当前业务授权；下载前后复权并核原字节。 */
import { createHash, randomUUID } from "node:crypto";
import type { CorePrincipal } from "@rental-os/core-contracts";
import type { CoreHostSqlTransaction } from "@rental-os/core-host/mysql";
import type { PlatformCoreBusinessAudit, PlatformCoreTransaction } from "@rental-os/platform-core-host";
import { frozenFileContentHash } from "@rental-os/platform-contracts/file-content-binding";
import { requestFingerprint } from "@rental-os/platform-contracts/request-fingerprint";
import { FileStorageApplication, FileStoragePrimitives, FileStorageRepository, type FileStorageApplicationParticipants,
  type FileStorageApplicationTransaction, type FileStorageAuthority, type StoredFileAsset } from "@rental-os/platform-server/files";
import { IdSchema, OperationIdSchema } from "./contracts";
import { assertFleetFileType, FleetFileIdSchema, FleetFrozenFileSchema } from "./delivery";
import { BeginFleetFileSchema, CompleteFleetFileSchema, FleetFileScopeSchema, FLEET_FILE_SCENES, type FleetFileScope } from "./file-contracts";
import { FleetIntakeError } from "./errors";
import { FLEET_INTAKE_CORE_ID as CORE_ID } from "./identity";

type TxWithFiles = PlatformCoreTransaction & FileStorageApplicationTransaction;
export type FleetFileAction = "upload" | "receipt" | "download";
type FileOwner = { businessType: FleetFileScope["kind"]; businessId: string; uploadScene: string;
  principal: CorePrincipal; actorUserId?: string };
type FileConfig = NonNullable<Awaited<ReturnType<FileStorageApplicationParticipants<TxWithFiles>["runtimeConfig"]>>>;
type FileRow = { kind: string; scopeId: string; version: number | bigint; contentHash: string; actorId: string };
export type FleetFileAssetReader = Pick<FileStorageApplicationTransaction["fileAsset"], "findFirst">;
class FleetObjectBytes extends FileStoragePrimitives {
  read(config: FileConfig, asset: StoredFileAsset) { return this.readObjectContent(config, asset.storageKey, asset.mimeType, asset.sizeBytes); }
}
const unavailable = () => new FleetIntakeError("unavailable", "原附件目前無法讀取，請稍後核對。");
export async function readFleetFrozenFile(tx: CoreHostSqlTransaction, assets: FleetFileAssetReader,
  tenantId: string, target: FleetFileScope, fileId: string, expectedVersion?: number) {
  const scope = FleetFileScopeSchema.parse(target); FleetFileIdSchema.parse(fileId); IdSchema.parse(tenantId);
  const rows = await tx.$queryRaw<FileRow[]>`SELECT scope_kind AS kind, scope_id AS scopeId,
    business_version AS version, content_hash AS contentHash, actor_id AS actorId FROM core_fleet_intake_files
    WHERE tenant_id=${tenantId} AND file_asset_id=${fileId}`;
  const row = rows[0], asset = await assets.findFirst({ where: { id: fileId, tenantId, status: "active" } });
  if (rows.length !== 1 || row.kind !== scope.kind || row.scopeId !== scope.id
    || expectedVersion !== undefined && Number(row.version) !== expectedVersion
    || !asset || asset.id !== fileId || asset.tenantId !== tenantId || asset.status !== "active"
    || asset.businessModule !== CORE_ID || asset.businessType !== scope.kind || asset.businessId !== scope.id
    || asset.uploadScene !== FLEET_FILE_SCENES[scope.kind] || asset.uploadedBy !== row.actorId
    || row.contentHash !== frozenFileContentHash(asset)) throw new FleetIntakeError("not_found", "原附件不在目前案件、用途或版本範圍。");
  const display = FleetFrozenFileSchema.parse({ fileAssetId: asset.id, fileName: asset.fileName,
    mimeType: asset.mimeType, sizeBytes: asset.sizeBytes, contentHash: row.contentHash });
  assertFleetFileType(display, scope.kind === "template" || scope.kind === "contract");
  return { asset, row, display };
}
export function createFleetFileRuntime<Tx extends TxWithFiles>(input: {
  files: Omit<FileStorageApplicationParticipants<Tx>, "allowSimulation" | "excludedUploadScene">;
  authorize(tx: Tx, principal: CorePrincipal, scope: FleetFileScope, action: FleetFileAction, fileId?: string): Promise<{
    version: number; revalidate(): Promise<void> }>;
  audit: PlatformCoreBusinessAudit<Tx>;
}) {
  const inTx = <T>(work: (tx: Tx) => Promise<T>, tx?: Tx) => tx ? work(tx) : input.files.transaction(work);
  const owner = (principal: CorePrincipal, scope: FleetFileScope): FileOwner => {
    if (principal.audience !== "operator") throw new FleetIntakeError("denied", "附件需要目前租戶成員身分。");
    return { principal, actorUserId: principal.subjectId, businessType: scope.kind, businessId: scope.id, uploadScene: FLEET_FILE_SCENES[scope.kind] };
  };
  const requireOwner = (tenantId: string, value: FileOwner | undefined,
    target: { businessModule: string; businessType: string; businessId: string | null; uploadScene: string }) => {
    if (!value || value.principal.audience !== "operator" || value.principal.tenantId !== tenantId
      || target.businessModule !== CORE_ID || target.businessType !== value.businessType
      || target.businessId !== value.businessId || target.uploadScene !== value.uploadScene)
      throw new FleetIntakeError("not_found", "附件不在目前業務範圍。");
    return { principal: value.principal, scope: FleetFileScopeSchema.parse({ kind: value.businessType, id: value.businessId }) };
  };
  const audit = (tx: Tx, principal: CorePrincipal, scope: FleetFileScope, fileId: string, operationId: string, state: string) =>
    input.audit.recordCoreBusinessReceipt(tx, { coreId: CORE_ID, tenantId: principal.tenantId, userId: principal.subjectId,
      targetType: "fleet-file", targetId: fileId, operationId, revision: 1, state,
      fingerprint: requestFingerprint([scope.kind, scope.id, fileId, state]) });
  const authority = (kind: FleetFileScope["kind"]): FileStorageAuthority<FileOwner, Tx> => ({
    binding: { businessModule: CORE_ID, businessType: kind, uploadScene: FLEET_FILE_SCENES[kind] },
    authorityKey: () => { throw new Error("fleet_files_require_authenticated_delivery"); },
    isTenantSharedBinding: () => true,
    assertUpload: ({ tenantId, request, owner: value }, tx) => {
      const { principal, scope } = requireOwner(tenantId, value, request);
      BeginFleetFileSchema.parse({ operationId: request.idempotencyKey, fileName: request.fileName, mimeType: request.mimeType, sizeBytes: request.sizeBytes });
      assertFleetFileType(request, kind === "template" || kind === "contract");
      return inTx(async transaction => { const lease = await input.authorize(transaction, principal, scope, "upload"); await lease.revalidate(); }, tx);
    },
    assertAsset: ({ tenantId, asset, owner: value, operation }, tx) => {
      const { principal, scope } = requireOwner(tenantId, value, asset);
      if (!["receipt", "complete"].includes(operation) || asset.uploadedBy !== principal.subjectId)
        throw new FleetIntakeError("denied", "僅原上傳人可核對或完成此上傳。");
      return inTx(async transaction => {
        const lease = await input.authorize(transaction, principal, scope, asset.status === "active" ? "receipt" : "upload");
        if (asset.status === "active") await readFleetFrozenFile(transaction, transaction.fileAsset, tenantId, scope, asset.id);
        await lease.revalidate();
      }, tx);
    },
    afterActivate: async ({ tenantId, asset, owner: value, contentHash, session }, tx) => {
      const { principal, scope } = requireOwner(tenantId, value, asset);
      if (!contentHash || contentHash !== frozenFileContentHash(asset)) throw unavailable();
      const lease = await input.authorize(tx, principal, scope, "upload");
      assertFleetFileType(asset, kind === "template" || kind === "contract");
      const changed = await tx.$executeRaw`INSERT INTO core_fleet_intake_files
        (tenant_id,file_asset_id,scope_kind,scope_id,business_version,content_hash,actor_id,attached_at)
        VALUES (${tenantId},${asset.id},${scope.kind},${scope.id},${lease.version},${contentHash},${principal.subjectId},${new Date().toISOString()})`;
      if (changed !== 1) throw new FleetIntakeError("conflict", "附件關聯未保存。");
      await audit(tx, principal, scope, asset.id, session.id, "attached"); await lease.revalidate();
    }
  });
  const files = new FileStorageApplication({ ...input.files, allowSimulation: false, excludedUploadScene: undefined },
    (Object.keys(FLEET_FILE_SCENES) as FleetFileScope["kind"][]).map(authority));
  const records = new FileStorageRepository(input.files.store), reader = new FleetObjectBytes();
  let reads = 0;
  const projectSession = (session: { sessionId: string; fileAssetId: string; status: string; expiresAt: string; uploadUrl?: string; uploadHeaders?: Record<string, string> }) =>
    ({ sessionId: session.sessionId, fileAssetId: session.fileAssetId, status: session.status, expiresAt: session.expiresAt,
      ...(session.uploadUrl ? { uploadUrl: session.uploadUrl, uploadHeaders: session.uploadHeaders } : {}) });
  return {
    async begin(principal: CorePrincipal, target: unknown, value: unknown) {
      const scope = FleetFileScopeSchema.parse(target), { operationId, ...metadata } = BeginFleetFileSchema.parse(value);
      return projectSession(await files.createUploadSession(principal.tenantId, { ...metadata, businessModule: CORE_ID,
        businessType: scope.kind, businessId: scope.id, uploadScene: FLEET_FILE_SCENES[scope.kind], idempotencyKey: operationId }, owner(principal, scope)));
    },
    async receipt(principal: CorePrincipal, target: unknown, sessionId: string) {
      const scope = FleetFileScopeSchema.parse(target);
      return projectSession(await files.readUploadReceipt(principal.tenantId, IdSchema.parse(sessionId), owner(principal, scope)));
    },
    async receiptByOperation(principal: CorePrincipal, target: unknown, operationId: string) {
      const scope = FleetFileScopeSchema.parse(target); OperationIdSchema.parse(operationId);
      await input.files.transaction(async tx => { const lease = await input.authorize(tx, principal, scope, "receipt"); await lease.revalidate(); });
      const session = await records.findUploadSession(principal.tenantId, { idempotencyKey: operationId });
      if (!session) throw new FleetIntakeError("not_found", "原上傳尚不可核對。");
      return projectSession(await files.readUploadReceipt(principal.tenantId, session.id, owner(principal, scope)));
    },
    async complete(principal: CorePrincipal, target: unknown, sessionId: string, value: unknown) {
      const scope = FleetFileScopeSchema.parse(target);
      const asset = await files.completeUpload(principal.tenantId, IdSchema.parse(sessionId), CompleteFleetFileSchema.parse(value), owner(principal, scope));
      return input.files.transaction(async tx => {
        const lease = await input.authorize(tx, principal, scope, "receipt");
        const result = await readFleetFrozenFile(tx, tx.fileAsset, principal.tenantId, scope, asset.id);
        await lease.revalidate(); return result.display;
      });
    },
    async download(principal: CorePrincipal, target: unknown, fileId: string,
      deliver: (bytes: Buffer, display: import("./delivery").FleetFrozenFile) => Promise<void>) {
      const scope = FleetFileScopeSchema.parse(target); FleetFileIdSchema.parse(fileId);
      if (reads >= 4) throw unavailable();
      ++reads;
      try {
        const original = await input.files.transaction(async tx => {
          const lease = await input.authorize(tx, principal, scope, "download", fileId);
          const value = await readFleetFrozenFile(tx, tx.fileAsset, principal.tenantId, scope, fileId);
          await lease.revalidate(); return value;
        });
        const config = await input.files.runtimeConfig(principal.tenantId, original.asset.storageProvider);
        if (!config || frozenFileContentHash(original.asset, config) !== original.row.contentHash) throw unavailable();
        let bytes: Buffer;
        try { bytes = await reader.read(config, original.asset); } catch { throw unavailable(); }
        if (bytes.length !== original.display.sizeBytes || createHash("sha256").update(bytes).digest("hex") !== original.row.contentHash)
          throw new FleetIntakeError("conflict", "原附件位元組或摘要不一致。");
        const display = await input.files.transaction(async tx => {
          await input.files.assertEnabled(tx, principal.tenantId, config);
          const lease = await input.authorize(tx, principal, scope, "download", fileId);
          const current = await readFleetFrozenFile(tx, tx.fileAsset, principal.tenantId, scope, fileId);
          if (current.asset.storageKey !== original.asset.storageKey || current.asset.updatedAt.getTime() !== original.asset.updatedAt.getTime()
            || requestFingerprint(current.display) !== requestFingerprint(original.display)
            || frozenFileContentHash(current.asset, config) !== original.row.contentHash) throw unavailable();
          await audit(tx, principal, scope, fileId, randomUUID(), "downloaded"); await lease.revalidate(); return current.display;
        });
        await deliver(bytes, display);
      } finally { --reads; }
    }
  };
}
