/** AGW-04.1 运行时能力就绪投影与 AGW-04.2 读写冷热执行通道协调器。
 * 负责：模板/企业配置/员工权限三方交集投影、6 态就绪语义、read/simulate/draft 快通道与
 * commit 重型提交通道隔离、审批/检查点/幂等键强门禁，以及停用后的原键 reconcileRead 保留。
 * 不负责：直接持 Prisma 连接、修改业务 Core 规则、绕过原 Auth/Guard/审批或编造执行收据。 */
import { createHash } from 'node:crypto';
import { hasEffectivePermission } from '@rental-os/platform-server/permission-match';
import { isAiExtensibleProposalTarget } from '@rental-os/platform-contracts';

export type RuntimeCapabilityEffectLevel = 'read' | 'simulate' | 'draft' | 'commit';
export type RuntimeCapabilityApprovalPolicy = 'none' | 'policy_conditional' | 'mandatory_proposal';
export type RuntimeExecutionChannel = 'fast_path' | 'commit_path';

export type RuntimeCapabilityRef = Readonly<{
  id: string;
  version: string;
}>;

export type RuntimeCapabilityDescriptor = Readonly<{
  coreId: string;
  id: string;
  version: string;
  effectLevel: RuntimeCapabilityEffectLevel;
  tool: Readonly<{ code: string; version: string }>;
  permissions: readonly string[];
  projectionPolicy: string;
  preconditions: readonly string[];
  approvalPolicy: RuntimeCapabilityApprovalPolicy;
  idempotencyPolicy?: string;
  reconcileRead?: RuntimeCapabilityRef;
  proposalTarget?: string;
}>;

export type RuntimePresetDescriptor = Readonly<{
  coreId: string;
  presetId: string;
  templateVersion: string;
  permissions: readonly string[];
  capabilities: readonly RuntimeCapabilityRef[];
  requireApprovalFor: readonly RuntimeCapabilityRef[];
}>;

export type RuntimeTenantConfigurationSnapshot = Readonly<{
  coreId: string;
  presetId: string;
  templateVersion: string;
  enabled: boolean;
  revision: number;
  assignees: Readonly<{ users: readonly string[]; roles: readonly string[] }>;
  allowedCapabilities?: readonly RuntimeCapabilityRef[];
  requireApprovalFor?: readonly RuntimeCapabilityRef[];
}>;

export type RuntimePrincipalSnapshot = Readonly<{
  tenantId: string;
  userId: string;
  roleIds: readonly string[];
  effectivePermissions: readonly string[];
  workspaceId?: string;
}>;

export type RuntimeHostReadiness = Readonly<{
  assembledCapabilities: readonly RuntimeCapabilityRef[];
  runtimeReady: boolean;
  dataReady: boolean;
  modelReady: boolean;
}>;

/** AGW-04.1 要求的六态就绪语义：清楚区分已登记、已装配、已启用、当前有权、仅预览与可执行。 */
export type CapabilityReadinessState =
  | 'unregistered'
  | 'registered'
  | 'assembled'
  | 'enabled'
  | 'preview_only'
  | 'executable';

export type CapabilityReadinessProjection = Readonly<{
  capabilityId: string;
  version: string;
  coreId: string;
  effectLevel: RuntimeCapabilityEffectLevel;
  channel: RuntimeExecutionChannel;
  state: CapabilityReadinessState;
  flags: Readonly<{
    registered: boolean;
    assembled: boolean;
    enabled: boolean;
    authorized: boolean;
    previewOnly: boolean;
    executable: boolean;
  }>;
  approvalRequired: boolean;
  reconcileRead?: RuntimeCapabilityRef;
  unavailableReason?:
    | 'not_registered'
    | 'not_assembled'
    | 'tenant_disabled'
    | 'not_in_tenant_restriction'
    | 'missing_reconcile_read'
    | 'member_not_assigned'
    | 'permission_denied'
    | 'runtime_not_ready'
    | 'data_not_ready'
    | 'model_not_ready';
}>;

export type CapabilityCheckpointEvidence = Readonly<{
  checkpointId: string;
  evidenceRef: string;
  verifiedAt: string;
}>;

export type CapabilityApprovalProof = Readonly<{
  approvalId: string;
  target: string;
  targetVersion: number;
  payloadHash: string;
  status: 'approved';
  decidedBy: string;
  decidedAt: string;
}>;

export class CapabilityChannelError extends Error {
  constructor(
    readonly code:
      | 'AI_CAPABILITY_UNREGISTERED'
      | 'AI_CAPABILITY_DISABLED'
      | 'AI_ACCESS_DENIED'
      | 'AI_CHANNEL_MISMATCH'
      | 'AI_APPROVAL_REQUIRED'
      | 'AI_APPROVAL_MISMATCH'
      | 'AI_CHECKPOINT_UNSATISFIED'
      | 'AI_IDEMPOTENCY_REQUIRED'
      | 'AI_RECONCILE_UNAVAILABLE'
      | 'AI_CONCURRENCY_EXCEEDED'
      | 'AI_REVISION_CONFLICT',
    message: string,
  ) {
    super(message);
    this.name = 'CapabilityChannelError';
  }
}

function refKey(ref: RuntimeCapabilityRef): string {
  return `${ref.id}@${ref.version}`;
}

export function classifyExecutionChannel(effectLevel: RuntimeCapabilityEffectLevel): RuntimeExecutionChannel {
  return effectLevel === 'commit' ? 'commit_path' : 'fast_path';
}

export function computeCanonicalPayloadHash(payload: unknown): string {
  const canonicalize = (value: unknown): unknown => {
    if (value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(canonicalize);
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) out[key] = canonicalize(v);
    }
    return out;
  };
  return createHash('sha256').update(JSON.stringify(canonicalize(payload))).digest('hex');
}

function principalMatchesAssignees(
  principal: RuntimePrincipalSnapshot,
  assignees: RuntimeTenantConfigurationSnapshot['assignees'],
): boolean {
  if (assignees.users.includes(principal.userId)) return true;
  return principal.roleIds.some(role => assignees.roles.includes(role));
}

function principalHasAllPermissions(
  principal: RuntimePrincipalSnapshot,
  required: readonly string[],
): boolean {
  return required.every(perm => hasEffectivePermission(principal.effectivePermissions, perm));
}

/** 计算单个能力的运行时就绪投影（模板 ∩ 企业配置 ∩ 员工权限 ∩ 宿主就绪）。
 * 纯声明不授予执行权；仅当五道门禁全部满足才返回 executable。 */
export function projectRuntimeCapabilityReadiness(input: {
  registeredCapabilities: readonly RuntimeCapabilityDescriptor[];
  preset: RuntimePresetDescriptor;
  tenantConfig: RuntimeTenantConfigurationSnapshot | null;
  principal: RuntimePrincipalSnapshot;
  hostReadiness: RuntimeHostReadiness;
  target: RuntimeCapabilityRef;
}): CapabilityReadinessProjection {
  const { registeredCapabilities, preset, tenantConfig, principal, hostReadiness, target } = input;
  const targetKey = refKey(target);
  const descriptor = registeredCapabilities.find(c => refKey(c) === targetKey);
  if (!descriptor) {
    return Object.freeze({
      capabilityId: target.id,
      version: target.version,
      coreId: preset.coreId,
      effectLevel: 'read',
      channel: 'fast_path',
      state: 'unregistered',
      flags: Object.freeze({
        registered: false,
        assembled: false,
        enabled: false,
        authorized: false,
        previewOnly: false,
        executable: false,
      }),
      approvalRequired: false,
      unavailableReason: 'not_registered',
    });
  }

  const channel = classifyExecutionChannel(descriptor.effectLevel);
  const inPreset = preset.capabilities.some(c => refKey(c) === targetKey);
  const assembled = inPreset && hostReadiness.assembledCapabilities.some(c => refKey(c) === targetKey);
  const approvalRequired =
    descriptor.approvalPolicy === 'mandatory_proposal'
    || preset.requireApprovalFor.some(r => refKey(r) === targetKey)
    || Boolean(tenantConfig?.requireApprovalFor?.some(r => refKey(r) === targetKey));

  if (!assembled) {
    return Object.freeze({
      capabilityId: descriptor.id,
      version: descriptor.version,
      coreId: descriptor.coreId,
      effectLevel: descriptor.effectLevel,
      channel,
      state: 'registered',
      flags: Object.freeze({
        registered: true,
        assembled: false,
        enabled: false,
        authorized: false,
        previewOnly: false,
        executable: false,
      }),
      approvalRequired,
      reconcileRead: descriptor.reconcileRead,
      unavailableReason: 'not_assembled',
    });
  }

  if (!tenantConfig || !tenantConfig.enabled || tenantConfig.coreId !== descriptor.coreId) {
    return Object.freeze({
      capabilityId: descriptor.id,
      version: descriptor.version,
      coreId: descriptor.coreId,
      effectLevel: descriptor.effectLevel,
      channel,
      state: 'assembled',
      flags: Object.freeze({
        registered: true,
        assembled: true,
        enabled: false,
        authorized: false,
        previewOnly: false,
        executable: false,
      }),
      approvalRequired,
      reconcileRead: descriptor.reconcileRead,
      unavailableReason: 'tenant_disabled',
    });
  }

  const allowedByTenant = tenantConfig.allowedCapabilities ?? preset.capabilities;
  const inTenantSubset = allowedByTenant.some(c => refKey(c) === targetKey);
  if (!inTenantSubset) {
    return Object.freeze({
      capabilityId: descriptor.id,
      version: descriptor.version,
      coreId: descriptor.coreId,
      effectLevel: descriptor.effectLevel,
      channel,
      state: 'assembled',
      flags: Object.freeze({
        registered: true,
        assembled: true,
        enabled: false,
        authorized: false,
        previewOnly: false,
        executable: false,
      }),
      approvalRequired,
      reconcileRead: descriptor.reconcileRead,
      unavailableReason: 'not_in_tenant_restriction',
    });
  }

  // 写入类能力若缺失原结果核对能力（或被企业配置裁掉），保持不可启用（fail closed）
  if ((descriptor.effectLevel === 'draft' || descriptor.effectLevel === 'commit')
    && (!descriptor.reconcileRead || !allowedByTenant.some(c => refKey(c) === refKey(descriptor.reconcileRead!)))) {
    return Object.freeze({
      capabilityId: descriptor.id,
      version: descriptor.version,
      coreId: descriptor.coreId,
      effectLevel: descriptor.effectLevel,
      channel,
      state: 'assembled',
      flags: Object.freeze({
        registered: true,
        assembled: true,
        enabled: false,
        authorized: false,
        previewOnly: false,
        executable: false,
      }),
      approvalRequired,
      reconcileRead: descriptor.reconcileRead,
      unavailableReason: 'missing_reconcile_read',
    });
  }

  const assigned = principalMatchesAssignees(principal, tenantConfig.assignees);
  if (!assigned) {
    return Object.freeze({
      capabilityId: descriptor.id,
      version: descriptor.version,
      coreId: descriptor.coreId,
      effectLevel: descriptor.effectLevel,
      channel,
      state: 'enabled',
      flags: Object.freeze({
        registered: true,
        assembled: true,
        enabled: true,
        authorized: false,
        previewOnly: false,
        executable: false,
      }),
      approvalRequired,
      reconcileRead: descriptor.reconcileRead,
      unavailableReason: 'member_not_assigned',
    });
  }

  const requiredPerms = [...new Set([...preset.permissions, ...descriptor.permissions])];
  if (!principalHasAllPermissions(principal, requiredPerms)) {
    return Object.freeze({
      capabilityId: descriptor.id,
      version: descriptor.version,
      coreId: descriptor.coreId,
      effectLevel: descriptor.effectLevel,
      channel,
      state: 'enabled',
      flags: Object.freeze({
        registered: true,
        assembled: true,
        enabled: true,
        authorized: false,
        previewOnly: false,
        executable: false,
      }),
      approvalRequired,
      reconcileRead: descriptor.reconcileRead,
      unavailableReason: 'permission_denied',
    });
  }

  if (!hostReadiness.runtimeReady || !hostReadiness.dataReady || !hostReadiness.modelReady) {
    const unavailableReason = !hostReadiness.runtimeReady
      ? 'runtime_not_ready'
      : !hostReadiness.dataReady
        ? 'data_not_ready'
        : 'model_not_ready';
    return Object.freeze({
      capabilityId: descriptor.id,
      version: descriptor.version,
      coreId: descriptor.coreId,
      effectLevel: descriptor.effectLevel,
      channel,
      state: 'preview_only',
      flags: Object.freeze({
        registered: true,
        assembled: true,
        enabled: true,
        authorized: true,
        previewOnly: true,
        executable: false,
      }),
      approvalRequired,
      reconcileRead: descriptor.reconcileRead,
      unavailableReason,
    });
  }

  return Object.freeze({
    capabilityId: descriptor.id,
    version: descriptor.version,
    coreId: descriptor.coreId,
    effectLevel: descriptor.effectLevel,
    channel,
    state: 'executable',
    flags: Object.freeze({
      registered: true,
      assembled: true,
      enabled: true,
      authorized: true,
      previewOnly: false,
      executable: true,
    }),
    approvalRequired,
    reconcileRead: descriptor.reconcileRead,
  });
}

export type FastPathExecutionRequest<Input> = Readonly<{
  capability: RuntimeCapabilityRef;
  input: Input;
  signal?: AbortSignal;
}>;

export type FastPathExecutionResult<Output> = Readonly<{
  status: 'ok';
  channel: 'fast_path';
  effectLevel: 'read' | 'simulate' | 'draft';
  capability: RuntimeCapabilityRef;
  projectionPolicy: string;
  output: Output;
}>;

export type CommitPathExecutionRequest<Input> = Readonly<{
  capability: RuntimeCapabilityRef;
  input: Input;
  idempotencyKey: string;
  expectedRevision?: number;
  satisfiedCheckpoints: readonly CapabilityCheckpointEvidence[];
  approvalProof?: CapabilityApprovalProof;
  signal?: AbortSignal;
}>;

export type CommitPathExecutionResult<Output> =
  | Readonly<{
      status: 'committed';
      channel: 'commit_path';
      capability: RuntimeCapabilityRef;
      idempotencyKey: string;
      reconcileRead: RuntimeCapabilityRef;
      output: Output;
    }>
  | Readonly<{
      status: 'AI_RESULT_UNKNOWN';
      channel: 'commit_path';
      capability: RuntimeCapabilityRef;
      idempotencyKey: string;
      reconcileRead: RuntimeCapabilityRef;
      reason: string;
    }>;

export type ReconcileReadRequest = Readonly<{
  commitCapability: RuntimeCapabilityRef;
  idempotencyKey: string;
  signal?: AbortSignal;
}>;

export type ReconcileReadResult<Output> = Readonly<{
  status: 'reconciled';
  channel: 'fast_path';
  commitCapability: RuntimeCapabilityRef;
  reconcileRead: RuntimeCapabilityRef;
  idempotencyKey: string;
  output: Output;
}>;

export interface CapabilityExecutionPorts<CommitTx extends object = object> {
  readonly registeredCapabilities: readonly RuntimeCapabilityDescriptor[];
  readonly preset: RuntimePresetDescriptor;
  readCurrentTenantConfig(): Promise<RuntimeTenantConfigurationSnapshot | null>;
  readCurrentPrincipal(): Promise<RuntimePrincipalSnapshot>;
  readHostReadiness(): Promise<RuntimeHostReadiness>;
  /** 仅用于 commit 级写入的重型事务铁笼（例如 createAiTaskTransactionBoundary）。 */
  withCommitTransaction<T>(
    context: Readonly<{ capability: RuntimeCapabilityRef; idempotencyKey: string; expectedRevision?: number }>,
    run: (tx: CommitTx) => Promise<T>,
  ): Promise<T>;
  /** 识别超时、断线、传输未知等不确定结果；命中后一律落 AI_RESULT_UNKNOWN 走原键 reconcile。 */
  isUncertainCommitError?(error: unknown): boolean;
  readonly maxFastPathConcurrent?: number;
}

function defaultUncertainCommitError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const name = 'name' in error ? String((error as { name?: unknown }).name) : '';
  const code = 'code' in error ? String((error as { code?: unknown }).code) : '';
  const message = 'message' in error ? String((error as { message?: unknown }).message) : '';
  return name === 'AbortError'
    || code === 'ETIMEDOUT'
    || code === 'ECONNRESET'
    || code === 'AI_RESULT_UNKNOWN'
    || /timeout|aborted|disconnect|unknown/i.test(message);
}

/** 创建冷热分层执行协调器（AGW-04.2）。
 * - read/simulate/draft 走轻量快通道，绝不阻塞于重型提交事务锁；
 * - commit 强制现场复核授权、刚性检查点、命名空间审批哈希与幂等键，并进入提交事务铁笼；
 * - 即使写入能力被租户后续停用，原键 reconcileRead 仍按当前读权可用，避免历史/unknown 悬空。 */
export function createCapabilityExecutionCoordinator<CommitTx extends object = object>(
  ports: CapabilityExecutionPorts<CommitTx>,
) {
  const maxFastPath = Math.max(1, ports.maxFastPathConcurrent ?? 8);
  let activeFastPathCount = 0;

  const findDescriptor = (ref: RuntimeCapabilityRef): RuntimeCapabilityDescriptor => {
    const descriptor = ports.registeredCapabilities.find(item => refKey(item) === refKey(ref));
    if (!descriptor) {
      throw new CapabilityChannelError('AI_CAPABILITY_UNREGISTERED', `能力未登记: ${refKey(ref)}`);
    }
    return descriptor;
  };

  async function resolveCurrentProjection(ref: RuntimeCapabilityRef): Promise<{
    descriptor: RuntimeCapabilityDescriptor;
    projection: CapabilityReadinessProjection;
  }> {
    const descriptor = findDescriptor(ref);
    const [tenantConfig, principal, hostReadiness] = await Promise.all([
      ports.readCurrentTenantConfig(),
      ports.readCurrentPrincipal(),
      ports.readHostReadiness(),
    ]);
    const projection = projectRuntimeCapabilityReadiness({
      registeredCapabilities: ports.registeredCapabilities,
      preset: ports.preset,
      tenantConfig,
      principal,
      hostReadiness,
      target: ref,
    });
    return { descriptor, projection };
  }

  return Object.freeze({
    activeFastPathCount: () => activeFastPathCount,

    async inspectReadiness(ref: RuntimeCapabilityRef): Promise<CapabilityReadinessProjection> {
      const { projection } = await resolveCurrentProjection(ref);
      return projection;
    },

    async executeFastPath<Input, Output>(
      request: FastPathExecutionRequest<Input>,
      executor: (args: Readonly<{ input: Input; projectionPolicy: string; signal?: AbortSignal }>) => Promise<Output>,
    ): Promise<FastPathExecutionResult<Output>> {
      const { descriptor, projection } = await resolveCurrentProjection(request.capability);
      if (descriptor.effectLevel === 'commit') {
        throw new CapabilityChannelError('AI_CHANNEL_MISMATCH', `commit 能力禁止走快通道: ${refKey(request.capability)}`);
      }
      if (projection.state !== 'executable') {
        const code = projection.unavailableReason === 'tenant_disabled' || projection.unavailableReason === 'not_in_tenant_restriction'
          ? 'AI_CAPABILITY_DISABLED'
          : 'AI_ACCESS_DENIED';
        throw new CapabilityChannelError(code, `能力当前不可执行 (${projection.state}/${projection.unavailableReason ?? 'unknown'})`);
      }
      if (activeFastPathCount >= maxFastPath) {
        throw new CapabilityChannelError('AI_CONCURRENCY_EXCEEDED', `快通道并发已达上限 (${maxFastPath})`);
      }

      activeFastPathCount += 1;
      try {
        // 快通道绝不调用 ports.withCommitTransaction，连续只读/模拟不阻塞于重型写锁
        const output = await executor({
          input: request.input,
          projectionPolicy: descriptor.projectionPolicy,
          signal: request.signal,
        });
        return Object.freeze({
          status: 'ok' as const,
          channel: 'fast_path' as const,
          effectLevel: descriptor.effectLevel,
          capability: request.capability,
          projectionPolicy: descriptor.projectionPolicy,
          output,
        });
      } finally {
        activeFastPathCount -= 1;
      }
    },

    async executeCommitPath<Input, Output>(
      request: CommitPathExecutionRequest<Input>,
      executor: (tx: CommitTx, args: Readonly<{
        input: Input;
        idempotencyKey: string;
        expectedRevision?: number;
        projectionPolicy: string;
        signal?: AbortSignal;
      }>) => Promise<Output>,
    ): Promise<CommitPathExecutionResult<Output>> {
      const { descriptor, projection } = await resolveCurrentProjection(request.capability);
      if (descriptor.effectLevel !== 'commit') {
        throw new CapabilityChannelError('AI_CHANNEL_MISMATCH', `非 commit 能力无需走重型提交通道: ${refKey(request.capability)}`);
      }
      if (!request.idempotencyKey || !request.idempotencyKey.trim()) {
        throw new CapabilityChannelError('AI_IDEMPOTENCY_REQUIRED', 'commit 写入必须携带不可变幂等键');
      }
      if (!descriptor.reconcileRead) {
        throw new CapabilityChannelError('AI_RECONCILE_UNAVAILABLE', `commit 能力缺少原结果核对口: ${refKey(request.capability)}`);
      }
      if (projection.state !== 'executable') {
        const code = projection.unavailableReason === 'tenant_disabled' || projection.unavailableReason === 'not_in_tenant_restriction'
          ? 'AI_CAPABILITY_DISABLED'
          : 'AI_ACCESS_DENIED';
        throw new CapabilityChannelError(code, `commit 能力当前不可执行 (${projection.state}/${projection.unavailableReason ?? 'unknown'})`);
      }

      // 1. 强制校验 Core 刚性前置检查点
      const satisfiedMap = new Map(
        request.satisfiedCheckpoints
          .filter(item => item.checkpointId.trim() && item.evidenceRef.trim())
          .map(item => [item.checkpointId, item]),
      );
      for (const requiredCheckpoint of descriptor.preconditions) {
        if (!satisfiedMap.has(requiredCheckpoint)) {
          throw new CapabilityChannelError('AI_CHECKPOINT_UNSATISFIED', `缺少刚性前置检查点证据: ${requiredCheckpoint}`);
        }
      }

      // 2. 强制校验审批凭证（客户端布尔值不能替代准确版本与 payloadHash）
      if (projection.approvalRequired) {
        const proof = request.approvalProof;
        if (!proof || proof.status !== 'approved' || !proof.approvalId.trim()) {
          throw new CapabilityChannelError('AI_APPROVAL_REQUIRED', `能力 ${refKey(request.capability)} 需要有效服务端审批决定`);
        }
        if (!isAiExtensibleProposalTarget(proof.target)) {
          throw new CapabilityChannelError('AI_APPROVAL_MISMATCH', `审批目标不符合命名空间协议: ${proof.target}`);
        }
        if (descriptor.proposalTarget && proof.target !== descriptor.proposalTarget) {
          throw new CapabilityChannelError('AI_APPROVAL_MISMATCH', `审批目标不匹配: 预期 ${descriptor.proposalTarget}，实际 ${proof.target}`);
        }
        if (request.expectedRevision !== undefined && proof.targetVersion !== request.expectedRevision) {
          throw new CapabilityChannelError('AI_REVISION_CONFLICT', `审批绑定版本(${proof.targetVersion})与当前提交版本(${request.expectedRevision})不一致`);
        }
        const expectedHash = computeCanonicalPayloadHash(request.input);
        if (proof.payloadHash !== expectedHash) {
          throw new CapabilityChannelError('AI_APPROVAL_MISMATCH', '审批 payloadHash 与实际提交载荷不一致，拒绝派发');
        }
      }

      // 3. 进入重型提交铁笼，且提交前在事务内二次复权
      const isUncertain = ports.isUncertainCommitError ?? defaultUncertainCommitError;
      try {
        const output = await ports.withCommitTransaction(
          {
            capability: request.capability,
            idempotencyKey: request.idempotencyKey,
            expectedRevision: request.expectedRevision,
          },
          async tx => {
            const recheck = await resolveCurrentProjection(request.capability);
            if (recheck.projection.state !== 'executable') {
              throw new CapabilityChannelError('AI_ACCESS_DENIED', '提交事务内二次复权失败，中止写入');
            }
            return executor(tx, {
              input: request.input,
              idempotencyKey: request.idempotencyKey,
              expectedRevision: request.expectedRevision,
              projectionPolicy: descriptor.projectionPolicy,
              signal: request.signal,
            });
          },
        );
        return Object.freeze({
          status: 'committed' as const,
          channel: 'commit_path' as const,
          capability: request.capability,
          idempotencyKey: request.idempotencyKey,
          reconcileRead: descriptor.reconcileRead,
          output,
        });
      } catch (error) {
        if (error instanceof CapabilityChannelError) throw error;
        if (isUncertain(error)) {
          // 超时/断线/未知结果一律落 AI_RESULT_UNKNOWN，绝不换幂等键重试或假设已回滚
          return Object.freeze({
            status: 'AI_RESULT_UNKNOWN' as const,
            channel: 'commit_path' as const,
            capability: request.capability,
            idempotencyKey: request.idempotencyKey,
            reconcileRead: descriptor.reconcileRead,
            reason: error instanceof Error ? error.message : 'commit_outcome_uncertain',
          });
        }
        throw error;
      }
    },

    /** 历史/unknown 结果核对口：即使原 commit 能力被租户后续停用，只要当前主体仍具备
     * reconcileRead 所需读权限，仍可按原幂等键只读对账，避免结果被误删或悬空。 */
    async executeReconcileRead<Output>(
      request: ReconcileReadRequest,
      reader: (args: Readonly<{
        idempotencyKey: string;
        reconcileRead: RuntimeCapabilityRef;
        projectionPolicy: string;
        signal?: AbortSignal;
      }>) => Promise<Output>,
    ): Promise<ReconcileReadResult<Output>> {
      if (!request.idempotencyKey || !request.idempotencyKey.trim()) {
        throw new CapabilityChannelError('AI_IDEMPOTENCY_REQUIRED', '原结果核对必须提供原幂等键');
      }
      const commitDescriptor = findDescriptor(request.commitCapability);
      if (!commitDescriptor.reconcileRead) {
        throw new CapabilityChannelError('AI_RECONCILE_UNAVAILABLE', `能力未声明原结果核对口: ${refKey(request.commitCapability)}`);
      }
      const readDescriptor = findDescriptor(commitDescriptor.reconcileRead);
      if (readDescriptor.effectLevel !== 'read') {
        throw new CapabilityChannelError('AI_CHANNEL_MISMATCH', 'reconcileRead 必须指向只读能力');
      }
      const principal = await ports.readCurrentPrincipal();
      if (!principalHasAllPermissions(principal, readDescriptor.permissions)) {
        throw new CapabilityChannelError('AI_ACCESS_DENIED', '当前主体缺少原结果核对读权限');
      }
      const output = await reader({
        idempotencyKey: request.idempotencyKey,
        reconcileRead: commitDescriptor.reconcileRead,
        projectionPolicy: readDescriptor.projectionPolicy,
        signal: request.signal,
      });
      return Object.freeze({
        status: 'reconciled' as const,
        channel: 'fast_path' as const,
        commitCapability: request.commitCapability,
        reconcileRead: commitDescriptor.reconcileRead,
        idempotencyKey: request.idempotencyKey,
        output,
      });
    },
  });
}
