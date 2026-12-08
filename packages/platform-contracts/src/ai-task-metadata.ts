/** Original owner-scoped task list. Filters and cursors grant no access. */
import { AI_TASK_STATUSES_DRAFT, type AiTaskStatusDraft } from './ai-task';
import { leafClosed, leafEnum, leafId, leafInt, leafList, leafTime, type AiLeafSchemaDraft } from './ai-leaf-schema';
import { validateAiLeafSchemaValue } from './ai-leaf-schema-validation';
/** Filters narrow the current authorized owner scope; they never grant sharing.
 * Creation times are explicit instants in [createdFrom, createdBefore). */
export interface AiTaskMetadataQueryDraft {
  limit?: number; cursor?: string; status?: AiTaskStatusDraft; sceneCode?: string;
  initiatorId?: string; createdFrom?: string; createdBefore?: string;
  /** Bounded union for attention views; mutually exclusive with status. */
  statuses?: readonly AiTaskStatusDraft[];
  /** Search original task IDs/scene codes only; no model/body text search. */
  query?: string;
  /** Reauthorize saved recent locators; never treat a cached title as current. */
  taskIds?: readonly string[];
}
const status = leafEnum(...AI_TASK_STATUSES_DRAFT), time = leafTime;
export const AI_TASK_METADATA_SCHEMAS: Readonly<Record<string, AiLeafSchemaDraft>> = Object.freeze({
  AiTaskMetadataQueryDraft: leafClosed({ limit: leafInt(1, 50), cursor: { type: 'string', minLength: 1, maxLength: 512 },
    status, sceneCode: leafId(), initiatorId: leafId(), createdFrom: time, createdBefore: time,
    statuses: { ...leafList(status, AI_TASK_STATUSES_DRAFT.length, 1), uniqueItems: true }, query: { type: 'string', minLength: 1, maxLength: 160 },
    taskIds: { ...leafList(leafId(), 20, 1), uniqueItems: true } }, []),
  AiTaskMetadataPageDraft: leafClosed({ items: leafList(leafClosed({ taskId: leafId(), status, revision: leafInt(1, Number.MAX_SAFE_INTEGER),
    sceneCode: leafId(), sceneVersion: leafId(), createdAt: time, updatedAt: time,
    cancelRequestedAt: { ...time, type: ['string', 'null'] } }), 50),
    nextCursor: { type: ['string', 'null'], minLength: 1, maxLength: 512 } }),
});
export function isAiTaskMetadataQuery(value: unknown): value is AiTaskMetadataQueryDraft {
  if (!validateAiLeafSchemaValue(AI_TASK_METADATA_SCHEMAS.AiTaskMetadataQueryDraft, value, {})) return false;
  const query = value as AiTaskMetadataQueryDraft;
  return !(query.status && query.statuses) && (!query.query || query.query.trim().length > 0)
    && (!query.createdFrom || !query.createdBefore || Date.parse(query.createdFrom) < Date.parse(query.createdBefore));
}
/** Same closed source projection for task lists and saved-locator revalidation.
 * Validation cannot grant current identity, task or business access. */
export function isAiTaskMetadataPage(value: unknown, query: AiTaskMetadataQueryDraft): value is AiTaskMetadataPageDraft {
  if (!isAiTaskMetadataQuery(query) || !validateAiLeafSchemaValue(AI_TASK_METADATA_SCHEMAS.AiTaskMetadataPageDraft, value, {})) return false;
  const page = value as AiTaskMetadataPageDraft;
  if (page.items.length > (query.limit ?? 20) || new Set(page.items.map(row => row.taskId)).size !== page.items.length) return false;
  return page.items.every(row => (!query.status || row.status === query.status) && (!query.statuses || query.statuses.includes(row.status))
    && (!query.sceneCode || row.sceneCode === query.sceneCode) && (!query.taskIds || query.taskIds.includes(row.taskId))
    && (!query.createdFrom || Date.parse(row.createdAt) >= Date.parse(query.createdFrom))
    && (!query.createdBefore || Date.parse(row.createdAt) < Date.parse(query.createdBefore)));
}
export interface AiTaskMetadataPageDraft {
  items: Array<{ taskId: string; status: AiTaskStatusDraft; revision: number; sceneCode: string; sceneVersion: string;
    createdAt: string; updatedAt: string; cancelRequestedAt: string | null }>;
  nextCursor: string | null;
}

