import type { Prisma, PrismaClient } from '@prisma/client';
import type { AiExecutionContext } from '@rental-os/platform-contracts/ai-gateway';
import type { AiProfileScope, AiProfileServiceMode } from './provider-profile.ports';
import { aiPersistenceScopeColumns } from './persistence-scope';
import { isAiStepExecutionContext } from '../execution-context-validation';
import { requestFingerprint } from '@rental-os/platform-contracts/request-fingerprint';
import { AiTaskRepositoryError } from '../task-errors';
import type { aiTaskAccessFromContext } from './task-owner-access';
import type { AiTaskRepositoryOperation } from './task-persistence.repository';

export class AiScopeResolutionError extends Error {
  constructor(readonly code: 'AI_ACCESS_DENIED' | 'AI_SCOPE_CHANGED' | 'AI_RESOURCE_UNAVAILABLE' | 'AI_STORAGE_UNAVAILABLE') { super(code); }
}
export interface AiCurrentScopeAuthority {
  /** Bound to the real request/job credential by the application. Never accepts model identity fields. */
  resolve(): Promise<AiExecutionContext>;
}
const select = { id: true, kind: true, scopeKey: true, tenantId: true, workspaceId: true } satisfies Prisma.AiScopeSelect;
type ScopeRow = Prisma.AiScopeGetPayload<{ select: typeof select }>;

/** Resolve existing canonical scope metadata only. No scope creation, owner fallback,
 * provider selection or business authorization. Consumers must reauthorize each action.
 */
export class AiScopeRepository {
  constructor(private readonly db: Pick<PrismaClient, 'aiScope'>, private readonly authority: AiCurrentScopeAuthority,
    private readonly clock: () => Date = () => new Date()) {
    if (!authority || typeof authority.resolve !== 'function') throw new AiScopeResolutionError('AI_ACCESS_DENIED');
  }
  protected async current() {
    try {
      const context = structuredClone(await this.authority.resolve()), now = this.clock();
      if (!isAiStepExecutionContext(context) || !(now instanceof Date) || !Number.isFinite(now.getTime())
        || Date.parse(context.authorizedAt) > now.getTime()
        || (context.actor.kind === 'automation' && Date.parse(context.actor.expiresAt) <= now.getTime())) throw Error();
      const columns = aiPersistenceScopeColumns(context.scope);
      const { authorizedAt: _, requestId: __, ...identity } = context;
      return { context, columns, binding: requestFingerprint(identity) };
    } catch { throw new AiScopeResolutionError('AI_ACCESS_DENIED'); }
  }
  private async lookup(columns: ReturnType<typeof aiPersistenceScopeColumns>) {
    try { return await this.db.aiScope.findFirst({ where: { ...columns }, select }); }
    catch { throw new AiScopeResolutionError('AI_STORAGE_UNAVAILABLE'); }
  }
  private project(row: ScopeRow | null, columns: ReturnType<typeof aiPersistenceScopeColumns>): AiProfileScope {
    if (!row) throw new AiScopeResolutionError('AI_RESOURCE_UNAVAILABLE');
    if (row.kind !== columns.kind || row.scopeKey !== columns.scopeKey
      || row.tenantId !== columns.tenantId || row.workspaceId !== columns.workspaceId) throw new AiScopeResolutionError('AI_SCOPE_CHANGED');
    if (typeof row.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,35}$/.test(row.id)) throw new AiScopeResolutionError('AI_STORAGE_UNAVAILABLE');
    return { id: row.id, kind: row.kind,
      ...(row.tenantId !== null ? { tenantId: row.tenantId } : {}),
      ...(row.workspaceId !== null ? { workspaceId: row.workspaceId } : {}) };
  }
  async resolveCurrent(): Promise<{ context: AiExecutionContext; scope: AiProfileScope }> {
    const initial = await this.current(), row = await this.lookup(initial.columns);
    return this.finishCurrent(initial, row);
  }
  protected async finishCurrent(initial: Awaited<ReturnType<AiScopeRepository['current']>>, row: ScopeRow | null) {
    const current = await this.current();
    if (initial.binding !== current.binding) throw new AiScopeResolutionError('AI_SCOPE_CHANGED');
    return { context: current.context, scope: this.project(row, current.columns) };
  }
  async resolveRoutingScopes(mode: AiProfileServiceMode): Promise<{ context: AiExecutionContext; consumerScope: AiProfileScope; configurationScope: AiProfileScope }> {
    if (mode !== 'platform_managed' && mode !== 'tenant_managed') throw new AiScopeResolutionError('AI_ACCESS_DENIED');
    const initial = await this.current();
    if (mode === 'tenant_managed' && initial.context.scope.kind === 'platform') throw new AiScopeResolutionError('AI_ACCESS_DENIED');
    const ownerColumns = aiPersistenceScopeColumns(mode === 'platform_managed' ? { kind: 'platform' }
      : { kind: 'tenant', tenantId: initial.columns.tenantId! });
    const consumerRow = await this.lookup(initial.columns);
    const ownerRow = ownerColumns.scopeKey === initial.columns.scopeKey ? consumerRow : await this.lookup(ownerColumns);
    const current = await this.current();
    if (initial.binding !== current.binding) throw new AiScopeResolutionError('AI_SCOPE_CHANGED');
    return { context: current.context, consumerScope: this.project(consumerRow, current.columns), configurationScope: this.project(ownerRow, ownerColumns) };
  }
}

type MysqlScopeRow = Omit<ScopeRow, 'kind'> & { kind: 'platform' | 'tenant' | 'workspace' };
type OwnerRow = Pick<Prisma.AiTaskGetPayload<{}>, 'id' | 'scopeId' | 'scopeKind' | 'audience' | 'ownerKind' | 'ownerId' | 'archivedAt'>;
type PolicyRow = Pick<Prisma.AiTaskActionPolicyGetPayload<{}>, 'taskId' | 'operation' | 'revision' | 'requiredPermissions' | 'expiresAt'>;
const scopeKinds = { platform: 'PLATFORM', tenant: 'TENANT', workspace: 'WORKSPACE' } as const;
const audiences = { operator: 'OPERATOR', staff: 'STAFF', client: 'CLIENT', automation: 'AUTOMATION' } as const;
const actors = { user: 'USER', saas_admin: 'SAAS_ADMIN', customer: 'CUSTOMER', automation: 'AUTOMATION' } as const;
const scopeRow = (row: MysqlScopeRow | undefined): ScopeRow | null => row
  ? { id: row.id, kind: scopeKinds[row.kind], scopeKey: row.scopeKey, tenantId: row.tenantId, workspaceId: row.workspaceId } : null;

/** Internal MySQL projection selected only by the public tenant Native factory.
 * Both reads retain their own before/after identities; no observation crosses
 * the host's intervening business authorization or survives this transaction. */
export class PublicTenantNativeTaskScopes extends AiScopeRepository {
  constructor(private readonly native: Prisma.TransactionClient, authority: AiCurrentScopeAuthority, clock: () => Date) {
    super(native, authority, clock);
    if (!native || '$transaction' in native || typeof native.$queryRaw !== 'function')
      throw new AiScopeResolutionError('AI_STORAGE_UNAVAILABLE');
  }
  async resolveTaskOwner(taskId: string, access: ReturnType<typeof aiTaskAccessFromContext>) {
    // Other actor predicates (including automation policy expiry) keep the ORM path.
    if (access.scope.kind !== 'TENANT' || access.actor.kind !== 'user' || access.audience !== 'OPERATOR')
      throw new AiScopeResolutionError('AI_ACCESS_DENIED');
    const initial = await this.current(), columns = initial.columns;
    type Row = MysqlScopeRow & {
      taskId: string | null; taskScopeId: string | null; taskScopeKind: keyof typeof scopeKinds | null;
      taskAudience: keyof typeof audiences | null; taskOwnerKind: keyof typeof actors | null;
      taskOwnerId: string | null; taskArchivedAt: Date | null;
    };
    let row: Row | undefined;
    try {
      [row] = await this.native.$queryRaw<Row[]>`
        SELECT s.id, s.kind, s.scopeKey, s.tenantId, s.workspaceId,
          t.id AS taskId, t.scopeId AS taskScopeId, t.scopeKind AS taskScopeKind,
          t.audience AS taskAudience, t.ownerKind AS taskOwnerKind, t.ownerId AS taskOwnerId, t.archivedAt AS taskArchivedAt
        FROM ai_scopes s LEFT JOIN ai_tasks t ON t.scopeId = s.id AND t.scopeKind = s.kind
          AND t.id = ${taskId} AND t.archivedAt IS NULL
          AND t.scopeKind = ${access.scope.kind.toLowerCase()} AND t.audience = ${access.audience.toLowerCase()}
          AND t.ownerKind = ${access.actorKind.toLowerCase()} AND t.ownerId = ${access.actorId}
          AND s.kind = ${access.scope.kind.toLowerCase()} AND s.scopeKey = ${access.scope.scopeKey}
          AND s.tenantId <=> ${access.scope.tenantId} AND s.workspaceId <=> ${access.scope.workspaceId}
        WHERE s.kind = ${columns.kind.toLowerCase()} AND s.scopeKey = ${columns.scopeKey}
          AND s.tenantId <=> ${columns.tenantId} AND s.workspaceId <=> ${columns.workspaceId}
        LIMIT 1`;
    } catch { throw new AiScopeResolutionError('AI_STORAGE_UNAVAILABLE'); }
    const current = await this.finishCurrent(initial, scopeRow(row));
    const task: OwnerRow | null = row?.taskId === null || !row ? null : {
      id: row.taskId, scopeId: row.taskScopeId!, scopeKind: scopeKinds[row.taskScopeKind!],
      audience: audiences[row.taskAudience!], ownerKind: actors[row.taskOwnerKind!],
      ownerId: row.taskOwnerId!, archivedAt: row.taskArchivedAt
    };
    return { ...current, task };
  }
  async resolveTaskActionPolicy(taskId: string, operation: AiTaskRepositoryOperation) {
    const initial = await this.current(), columns = initial.columns;
    type Row = MysqlScopeRow & { policyTaskId: string | null; policyOperation: string | null;
      policyRevision: number | bigint | null; policyPermissions: Prisma.JsonValue; policyExpiresAt: Date | null };
    let row: Row | undefined;
    try {
      [row] = await this.native.$queryRaw<Row[]>`
        SELECT s.id, s.kind, s.scopeKey, s.tenantId, s.workspaceId,
          p.taskId AS policyTaskId, p.operation AS policyOperation, p.revision AS policyRevision,
          p.requiredPermissions AS policyPermissions, p.expiresAt AS policyExpiresAt
        FROM ai_scopes s LEFT JOIN ai_task_action_policies p ON p.scopeId = s.id
          AND p.taskId = ${taskId} AND p.operation = ${operation}
        WHERE s.kind = ${columns.kind.toLowerCase()} AND s.scopeKey = ${columns.scopeKey}
          AND s.tenantId <=> ${columns.tenantId} AND s.workspaceId <=> ${columns.workspaceId}
        LIMIT 1`;
    } catch { throw new AiTaskRepositoryError('AI_STORAGE_UNAVAILABLE'); }
    const current = await this.finishCurrent(initial, scopeRow(row));
    // The original reader validates dates, revisions and JSON. A missing joined
    // policy remains null; it must not turn a missing canonical scope into null.
    const policy: PolicyRow | null = row?.policyTaskId === null || !row ? null : {
      taskId: row.policyTaskId, operation: row.policyOperation!,
      // Prisma raw MySQL returns unsigned INT as bigint; restore the exact
      // original Int projection, without coercing JSON/string revisions.
      revision: typeof row.policyRevision === 'bigint'
        ? row.policyRevision >= 0n && row.policyRevision <= 4294967295n ? Number(row.policyRevision) : NaN
        : row.policyRevision!,
      requiredPermissions: row.policyPermissions, expiresAt: row.policyExpiresAt!
    };
    return { ...current, policy };
  }
}
