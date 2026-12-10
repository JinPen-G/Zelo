import type { PrismaClient } from '@prisma/client';
import type { AuthService } from './rental-adapters/auth.service';
import { AiTaskEventRepository } from './ai-task-event.repository';
import { AiTaskListRepository } from './ai-task-list.repository';
import { AiTaskRepository, AiTaskRepositoryError } from './ai-task.repository';
import { AiTaskResultRepository } from './runner/ai-task-result.repository';
import { AiScopeRepository } from './ai-scope.repository';
import { AiTaskCurrentIdentityAuthority } from './task-current-identity.authority';
import type { AiTaskCredentialSource } from './task-current-action.authority';
import { composePrismaTaskCurrentActionAuthority } from './prisma-task-action-policy.source';
import { TaskBudgetUsageReader, type TaskBudgetUsageDb } from './budget/task-budget-usage.reader';
import { TaskPerformanceReader } from './observability/task-performance.reader';
import type { TaskFaultObservationOptions } from './observability/task-fault-observation.reader';
import { AiTaskTransitionRepository } from './ai-task-transition.repository';
import type { AiTaskStopQueryDraft } from '@rental-os/shared';
import { createRelatedTaskObservation, type TaskReadRelationSource, type TaskRelationSubject } from '@rental-os/ai-native-server/task-observation';
import { createTaskCenterRelatedReadSources, type TaskCenterPersistedRelationRegistration } from './task-center-related-reads';

type Db = Pick<PrismaClient, '$transaction' | 'aiTask' | 'aiRun' | 'aiStep' | 'aiTaskResultArtifact' | 'aiScope' | 'aiTaskActionPolicy'>
  & Partial<Pick<PrismaClient, '$queryRaw'>>;

/**
 * Read-only by default. It exposes metadata, events and
 * durable results through the same current identity/action-policy boundary;
 * explicit server opt-in exposes only cancellation intent and its exact
 * receipt, not arbitrary transitions. No worker, lease, execution or refund.
 */
export function composePersistedTaskCenter(input: {
  db: Db;
  auth: Pick<AuthService, 'resolveAccessContext'>;
  credentials: AiTaskCredentialSource;
  clock?: () => Date;
  usageDb?: TaskBudgetUsageDb;
  performanceDb?: ConstructorParameters<typeof TaskPerformanceReader>[0];
  /** Trusted server-only diagnostic sources; never copied from HTTP input. */
  faultOptions?: TaskFaultObservationOptions;
  includeCancellation?: boolean;
  /** Explicit host registration for current related reads. An absent producer
   * is unavailable; ownership and every executable repository remain unchanged. */
  relatedReadSources?: readonly TaskReadRelationSource[];
  /** Selected persisted producers. The factory uses this request's original
   * subject resolver; a database or migration is not a registration. */
  persistedRelatedReadPolicies?: readonly TaskCenterPersistedRelationRegistration[]
    | ((subject: () => Promise<TaskRelationSubject>) => readonly TaskCenterPersistedRelationRegistration[]);
}) {
  const clock = input.clock ?? (() => new Date());
  const identity = new AiTaskCurrentIdentityAuthority(input.auth, input.credentials, clock);
  const scopes = new AiScopeRepository(input.db, identity, clock);
  const actions = composePrismaTaskCurrentActionAuthority({ ...input, scopes, clock });
  const tasks = new AiTaskRepository(input.db, actions, clock);
  const list = new AiTaskListRepository(input.db, {
    resolveList: async () => (await scopes.resolveCurrent()).context,
    authorizeMetadata: taskId => actions.resolve(taskId, 'read_metadata'),
    observePersistedMetadataPolicy: true
  }, clock);
  const events = new AiTaskEventRepository(input.db, actions, clock);
  const results = new AiTaskResultRepository(input.db, tasks, clock);
  const subject = async () => { const current = await scopes.resolveCurrent(); return { context: current.context, scopeId: current.scope.id }; };
  const related = createRelatedTaskObservation({ db: input.db, timelineDb: input.db, clock, subject,
    sources: input.relatedReadSources ?? createTaskCenterRelatedReadSources({ db: input.db, clock,
      registrations: typeof input.persistedRelatedReadPolicies === 'function'
        ? input.persistedRelatedReadPolicies(subject) : input.persistedRelatedReadPolicies }) });
  if (input.usageDb && !Object.is(input.db, input.usageDb)) throw new AiTaskRepositoryError('AI_RESOURCE_UNAVAILABLE');
  const usage = input.usageDb ? new TaskBudgetUsageReader(input.usageDb, actions, scopes, clock) : undefined;
  if (input.performanceDb && (!usage || !Object.is(input.db, input.performanceDb))) throw new AiTaskRepositoryError('AI_RESOURCE_UNAVAILABLE');
  const performance = usage && input.performanceDb ? new TaskPerformanceReader(input.performanceDb, actions, usage, clock, input.faultOptions) : undefined;
  const transitions = input.includeCancellation === true ? new AiTaskTransitionRepository(input.db, actions, clock) : undefined;
  const cancellation = transitions && Object.freeze({
    request: (query: AiTaskStopQueryDraft) => transitions.transition({ ...query, to: 'cancel_requested', reason: 'cancel_requested' }),
    read: (query: AiTaskStopQueryDraft) => transitions.readCancellationReceipt(query)
  });
  return Object.freeze({ tasks, list, related, events, results, usage, performance, ...(cancellation ? { cancellation } : {}) });
}
