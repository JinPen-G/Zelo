/** Original Task metadata and explicit related-task reads. Filters and
 * relation locators grant no access; the current producer authorizes fields. */
import { AI_TASK_STATUSES_DRAFT, AI_STEP_STATUSES_DRAFT, type AiTaskStatusDraft, type AiTaskSnapshotDraft } from './ai-task';
import { leafClosed, leafEnum, leafId, leafInt, leafList, leafTime, type AiLeafSchemaDraft } from './ai-leaf-schema';
import { validateAiLeafSchemaValue } from './ai-leaf-schema-validation';
export const AI_TASK_READ_RELATIONS = ['assignee', 'participant', 'supervisor'] as const;
export type AiTaskReadRelation = typeof AI_TASK_READ_RELATIONS[number];
export const AI_TASK_READ_PROJECTIONS = ['metadata', 'timeline'] as const;
export type AiTaskReadProjection = typeof AI_TASK_READ_PROJECTIONS[number];
/** Current server-owned evidence, never a browser grant. Sharing metadata and
 * timeline does not share results, financial data, approval or execution. */
export interface AiTaskReadRelationEvidence {
  version: 'task-read-relation-1'; taskId: string; scopeId: string; tenantId: string; subjectId: string;
  audience: 'operator' | 'staff'; relation: AiTaskReadRelation; state: 'active' | 'revoked'; revision: number;
  projections: readonly AiTaskReadProjection[]; requiredPermissions: readonly string[]; expiresAt: string;
  producerId: string; sourceKey: string; sourceRevision: string;
}
export const AI_TASK_READ_RELATION_SCHEMA = leafClosed({ version: leafEnum('task-read-relation-1'), taskId: leafId(), scopeId: leafId(),
  tenantId: leafId(), subjectId: leafId(), audience: leafEnum('operator', 'staff'), relation: leafEnum(...AI_TASK_READ_RELATIONS),
  state: leafEnum('active', 'revoked'), revision: leafInt(1, 4294967294),
  projections: { ...leafList(leafEnum(...AI_TASK_READ_PROJECTIONS), 2, 1), uniqueItems: true },
  requiredPermissions: { ...leafList({ type: 'string', minLength: 1, maxLength: 191 }, 64, 1), uniqueItems: true },
  expiresAt: leafTime, producerId: { type: 'string', minLength: 1, maxLength: 80, pattern: '^[a-z][a-z0-9.-]*$' },
  sourceKey: leafId(), sourceRevision: leafId() });
export const isAiTaskReadRelationEvidence = (value: unknown): value is AiTaskReadRelationEvidence =>
  validateAiLeafSchemaValue(AI_TASK_READ_RELATION_SCHEMA, value, {});
export const AI_TASK_SEARCH_SCENE_LIMIT = 64;
/** Filters narrow the current authorized owner scope; they never grant sharing.
 * Creation times are explicit instants in [createdFrom, createdBefore). */
export interface AiTaskMetadataQueryDraft {
  limit?: number; cursor?: string; status?: AiTaskStatusDraft; sceneCode?: string;
  initiatorId?: string; createdFrom?: string; createdBefore?: string;
  /** Bounded union for attention views; mutually exclusive with status. */
  statuses?: readonly AiTaskStatusDraft[];
  /** Search original task IDs/scene codes only; no model/body text search. */
  query?: string;
  /** Exact registered scene codes resolved from names, only with a query. */
  searchSceneCodes?: readonly string[];
  /** Reauthorize saved recent locators; never treat a cached title as current. */
  taskIds?: readonly string[];
  /** Only the explicit related reader consumes this; owner reads stay separate. */
  relation?: AiTaskReadRelation;
}
const status = leafEnum(...AI_TASK_STATUSES_DRAFT), time = leafTime;
const taskMetadata = leafClosed({ taskId: leafId(), status, revision: leafInt(1, Number.MAX_SAFE_INTEGER),
  sceneCode: leafId(), sceneVersion: leafId(), createdAt: time, updatedAt: time,
  cancelRequestedAt: { ...time, type: ['string', 'null'] } });
export interface AiTaskRelatedRead {
  version: 'task-related-read-1'; relation: AiTaskReadRelation; task: AiTaskMetadataPageDraft['items'][number];
  timeline: { state: 'not_granted' | 'unavailable' } | { state: 'available'; cursor: string;
    steps: Array<Omit<AiTaskSnapshotDraft['steps'][number], 'kind' | 'resultId'>> };
  /** Bounds a past observation, never authorizes the next read. */
  readValidity?: { checkedAt: string; metadataUntil: string; timelineUntil?: string };
  execution: 'read_only_no_start_no_dispatch';
}
export const AI_TASK_RELATED_READ_SCHEMA = leafClosed({ version: leafEnum('task-related-read-1'),
  relation: leafEnum(...AI_TASK_READ_RELATIONS), task: taskMetadata,
  timeline: { oneOf: [leafClosed({ state: leafEnum('not_granted', 'unavailable') }), leafClosed({ state: leafEnum('available'),
    cursor: { type: 'string', minLength: 1, maxLength: 20, pattern: '^(0|[1-9][0-9]*)$' },
    steps: leafList(leafClosed({ stepId: leafId(), runId: leafId(), sequence: leafInt(1, 4294967295),
      revision: leafInt(1, 4294967295), status: leafEnum(...AI_STEP_STATUSES_DRAFT) }), 1000) })] },
  readValidity: leafClosed({ checkedAt: time, metadataUntil: time, timelineUntil: time }, ['checkedAt', 'metadataUntil']),
  execution: leafEnum('read_only_no_start_no_dispatch') }, ['version', 'relation', 'task', 'timeline', 'execution']);
export function isAiTaskRelatedRead(value: unknown, taskId: string, relation: AiTaskReadRelation): value is AiTaskRelatedRead {
  if (!validateAiLeafSchemaValue(AI_TASK_RELATED_READ_SCHEMA, value, {})) return false;
  const result = value as AiTaskRelatedRead;
  if (result.readValidity) {
    const { checkedAt, metadataUntil, timelineUntil } = result.readValidity;
    const observed = Date.parse(checkedAt), metadataEnd = Date.parse(metadataUntil);
    if (!(metadataEnd > observed)) return false;
    if (result.timeline.state === 'available') {
      const timelineEnd = Date.parse(timelineUntil ?? '');
      if (!(timelineEnd > observed && timelineEnd <= metadataEnd)) return false;
    } else if (timelineUntil !== undefined) return false;
  }
  return result.task.taskId === taskId && result.relation === relation && (result.timeline.state !== 'available'
    || new Set(result.timeline.steps.map(step => step.stepId)).size === result.timeline.steps.length
      && new Set(result.timeline.steps.map(step => JSON.stringify([step.runId, step.sequence]))).size === result.timeline.steps.length);
}
export const AI_TASK_METADATA_SCHEMAS: Readonly<Record<string, AiLeafSchemaDraft>> = Object.freeze({
  AiTaskRelatedRead: AI_TASK_RELATED_READ_SCHEMA,
  AiTaskMetadataQueryDraft: leafClosed({ limit: leafInt(1, 50), cursor: { type: 'string', minLength: 1, maxLength: 512 },
    status, sceneCode: leafId(), initiatorId: leafId(), createdFrom: time, createdBefore: time,
    statuses: { ...leafList(status, AI_TASK_STATUSES_DRAFT.length, 1), uniqueItems: true }, query: { type: 'string', minLength: 1, maxLength: 160 },
    searchSceneCodes: { ...leafList(leafId(), AI_TASK_SEARCH_SCENE_LIMIT, 1), uniqueItems: true },
    taskIds: { ...leafList(leafId(), 20, 1), uniqueItems: true }, relation: leafEnum(...AI_TASK_READ_RELATIONS) }, []),
  AiTaskMetadataPageDraft: leafClosed({ items: leafList(taskMetadata, 50),
    nextCursor: { type: ['string', 'null'], minLength: 1, maxLength: 512 },
    readValidity: leafClosed({ checkedAt: time, items: leafList(leafClosed({ taskId: leafId(), metadataUntil: time }), 50),
      nextCursorUntil: time }, ['checkedAt', 'items']) }, ['items', 'nextCursor']),
});
export function isAiTaskMetadataQuery(value: unknown): value is AiTaskMetadataQueryDraft {
  if (!validateAiLeafSchemaValue(AI_TASK_METADATA_SCHEMAS.AiTaskMetadataQueryDraft, value, {})) return false;
  const query = value as AiTaskMetadataQueryDraft;
  return !(query.status && query.statuses) && !(query.relation && query.initiatorId) && (!query.query || query.query.trim().length > 0)
    && (!query.searchSceneCodes || !!query.query)
    && (!query.createdFrom || !query.createdBefore || Date.parse(query.createdFrom) < Date.parse(query.createdBefore));
}
/** Same closed source projection for task lists and saved-locator revalidation.
 * Validation cannot grant current identity, task or business access. */
export function isAiTaskMetadataPage(value: unknown, query: AiTaskMetadataQueryDraft): value is AiTaskMetadataPageDraft {
  if (!isAiTaskMetadataQuery(query) || !validateAiLeafSchemaValue(AI_TASK_METADATA_SCHEMAS.AiTaskMetadataPageDraft, value, {})) return false;
  const page = value as AiTaskMetadataPageDraft;
  if (page.items.length > (query.limit ?? 20) || new Set(page.items.map(row => row.taskId)).size !== page.items.length) return false;
  const validity = page.readValidity;
  if (validity) {
    const observed = Date.parse(validity.checkedAt);
    if (validity.items.length !== page.items.length || validity.items.some((item, index) => item.taskId !== page.items[index].taskId
      || !(Date.parse(item.metadataUntil) > observed))) return false;
    if (page.nextCursor === null) {
      if (validity.nextCursorUntil !== undefined) return false;
    } else {
      const boundary = validity.items.at(-1), cursorEnd = Date.parse(validity.nextCursorUntil ?? '');
      if (!boundary || !(cursorEnd > observed && cursorEnd <= Date.parse(boundary.metadataUntil))) return false;
    }
  }
  return page.items.every(row => (!query.status || row.status === query.status) && (!query.statuses || query.statuses.includes(row.status))
    && (!query.sceneCode || row.sceneCode === query.sceneCode) && (!query.taskIds || query.taskIds.includes(row.taskId))
    && (!query.createdFrom || Date.parse(row.createdAt) >= Date.parse(query.createdFrom))
    && (!query.createdBefore || Date.parse(row.createdAt) < Date.parse(query.createdBefore)));
}
export interface AiTaskMetadataPageDraft {
  items: Array<{ taskId: string; status: AiTaskStatusDraft; revision: number; sceneCode: string; sceneVersion: string;
    createdAt: string; updatedAt: string; cancelRequestedAt: string | null }>;
  nextCursor: string | null;
  /** Observation bounds only. The next request still uses the original guards. */
  readValidity?: { checkedAt: string; items: { taskId: string; metadataUntil: string }[]; nextCursorUntil?: string };
}

/** Convert a validated response to local monotonic deadlines. Counting from
 * the request start keeps clock skew and transport delay from extending reads. */
export function bindAiTaskMetadataWindow(page: AiTaskMetadataPageDraft, requestStartedAt: number, maxAgeMs = Infinity) {
  const { readValidity } = page;
  const until = (deadline: string | undefined) => requestStartedAt + (readValidity && deadline
    ? Math.min(maxAgeMs, Date.parse(deadline) - Date.parse(readValidity.checkedAt)) : maxAgeMs);
  return {
    records: page.items.map((task, index) => ({ task, until: until(readValidity?.items[index]?.metadataUntil) })),
    next: page.nextCursor === null ? null : { cursor: page.nextCursor, until: until(readValidity?.nextCursorUntil) },
  };
}

