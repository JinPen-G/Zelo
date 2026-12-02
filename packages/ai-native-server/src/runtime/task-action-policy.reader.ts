import type { Prisma, PrismaClient } from '@prisma/client';
import type { AiExecutionContext } from '@rental-os/platform-contracts/ai-gateway';
import { requestFingerprint } from '@rental-os/platform-contracts/request-fingerprint';
import { AiTaskRepositoryError } from '../task-errors';
import type { AiTaskRepositoryOperation } from './task-persistence.repository';
import type { AiTaskActionPolicySource } from './task-action-checks';
import type { AiScopeRepository, PublicTenantNativeTaskScopes } from './ai-scope.repository';
import { isAiStepExecutionContext } from '../execution-context-validation';

const policySelect = {
  taskId: true, operation: true, revision: true, requiredPermissions: true, expiresAt: true
} satisfies Prisma.AiTaskActionPolicySelect;

const operations: readonly string[] = [
  'read_metadata', 'read_events', 'claim_run', 'claim_recovery_run', 'release_run',
  'transition_task', 'read_step_terminal', 'takeover_run', 'request_input', 'submit_input', 'resume_input'
];

type PolicyRow = Prisma.AiTaskActionPolicyGetPayload<{ select: typeof policySelect }>;

/** Reads a server-owned task action policy. Missing/expired/malformed rows fail closed. */
export class PrismaTaskActionPolicySource implements AiTaskActionPolicySource {
  constructor(
    private readonly db: Pick<PrismaClient, 'aiTaskActionPolicy'>,
    private readonly scopes: Pick<AiScopeRepository, 'resolveCurrent'>,
    private readonly clock: () => Date = () => new Date(),
    private readonly native?: PublicTenantNativeTaskScopes
  ) {
    if (typeof db?.aiTaskActionPolicy?.findUnique !== 'function' || typeof scopes?.resolveCurrent !== 'function') {
      throw new AiTaskRepositoryError('AI_RESOURCE_UNAVAILABLE');
    }
  }

  async resolve(taskId: string, operation: AiTaskRepositoryOperation, context: AiExecutionContext) {
    return (await this.read(taskId, operation, context)).policy;
  }

  /** Internal Native consumer: return the canonical row actually read alongside
   * the policy. This performs the same full checks; it accepts no supplied scope. */
  async resolveWithScope(taskId: string, operation: AiTaskRepositoryOperation, context: AiExecutionContext) {
    if (!this.native) throw new AiTaskRepositoryError('AI_ACCESS_DENIED');
    return this.read(taskId, operation, context);
  }

  private async read(taskId: string, operation: AiTaskRepositoryOperation, context: AiExecutionContext) {
    if (!operations.includes(operation) || typeof taskId !== 'string' || !context) {
      throw new AiTaskRepositoryError('AI_ACCESS_DENIED');
    }
    const observed = this.native ? await this.native.resolveTaskActionPolicy(taskId, operation) : undefined;
    const current = structuredClone(observed ?? await this.scopes.resolveCurrent());
    if (!isAiStepExecutionContext(context) || !isAiStepExecutionContext(current.context)) {
      throw new AiTaskRepositoryError('AI_ACCESS_DENIED');
    }
    const { requestId: _currentRequest, authorizedAt: _currentTime, ...currentIdentity } = current.context;
    const { requestId: _request, authorizedAt: _time, ...requestedIdentity } = structuredClone(context);
    if (requestFingerprint(currentIdentity) !== requestFingerprint(requestedIdentity)) {
      throw new AiTaskRepositoryError('AI_ACCESS_DENIED');
    }
    let row: PolicyRow | null;
    if (observed) row = observed.policy;
    else try {
      row = await this.db.aiTaskActionPolicy.findUnique({
        where: { scopeId_taskId_operation: { scopeId: current.scope.id, taskId, operation } },
        select: policySelect
      });
    } catch {
      throw new AiTaskRepositoryError('AI_STORAGE_UNAVAILABLE');
    }
    if (!row || row.taskId !== taskId || row.operation !== operation
      || !Number.isSafeInteger(row.revision) || row.revision < 1
      || !(row.expiresAt instanceof Date) || !Number.isFinite(row.expiresAt.getTime())
      || row.expiresAt.getTime() <= this.clock().getTime()) return { scopeId: current.scope.id, policy: null };
    if (!Array.isArray(row.requiredPermissions) || row.requiredPermissions.length < 1 || row.requiredPermissions.length > 64
      || row.requiredPermissions.some(value => typeof value !== 'string' || value.length < 1 || value.length > 191)
      || new Set(row.requiredPermissions).size !== row.requiredPermissions.length) {
      throw new AiTaskRepositoryError('AI_ACCESS_DENIED');
    }
    return { scopeId: current.scope.id, policy: {
      taskId: row.taskId, operation: row.operation, revision: row.revision,
      expiresAt: row.expiresAt.toISOString(), requiredPermissions: [...row.requiredPermissions] as string[]
    } };
  }
}
