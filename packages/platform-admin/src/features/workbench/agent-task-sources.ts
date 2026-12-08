/** Trusted host contributions for original task reads. This adapter has no
 * creator, approval or execution port, and never returns arbitrary routes. */
import { CorePageDescriptorSchema, CorePageTextSchema, coreOriginalReadPage, corePageKey, type CorePageText, type CoreRegisteredPage } from '@rental-os/core-contracts';
import { CoreAiTaskWorkspaceReferenceSchema, type CoreAiTaskWorkspaceReference } from '@rental-os/core-contracts/ai';
import type { AiTaskMetadataPageDraft, AiTaskMetadataQueryDraft } from '@rental-os/platform-contracts';
import { agentCapabilityPath, type AgentCapabilityPreset } from './agent-capabilities';

export interface PlatformAgentTaskSource {
  id: string;
  coreId: string;
  /** Registered task-center page for current Core admission and page permissions.
   * Its new-business readiness is not a history-read permission. */
  pageId: string;
  label: CorePageText;
  sceneLabels?: Readonly<Record<string, CorePageText>>;
  /** 明确原读口实际覆盖的关系；未声明沿原兼容的本人发起范围，不能当作所有参与任务。 */
  relations?: readonly ('initiator' | 'assignee' | 'participant' | 'supervisor')[];
  /** Both reads retain the original server's subject, scope and object guards;
   * neither a visible source nor a successful read grants creation/execution. */
  list(query: AiTaskMetadataQueryDraft, signal: AbortSignal, current: () => boolean): Promise<AiTaskMetadataPageDraft>;
  workspace(taskId: string, signal: AbortSignal, current: () => boolean): Promise<CoreAiTaskWorkspaceReference>;
}

export function validateAgentTaskSources(sources: readonly PlatformAgentTaskSource[], pages: ReadonlyMap<string, CoreRegisteredPage<unknown>>) {
  if (sources.length > 32) throw new Error('Agent任务最多登记32个原读取来源');
  const seen = new Set<string>();
  for (const source of sources) {
    const key = corePageKey(source.coreId, source.id), page = pages.get(corePageKey(source.coreId, source.pageId));
    if (seen.has(key) || !page || page.path.includes(':') || page.definition.purpose === 'configuration'
      || !CorePageDescriptorSchema.shape.id.safeParse(source.id).success || !CorePageTextSchema.safeParse(source.label).success
      || typeof source.list !== 'function' || typeof source.workspace !== 'function'
      || source.relations && (!source.relations.length || new Set(source.relations).size !== source.relations.length
        || source.relations.some(relation => !['initiator', 'assignee', 'participant', 'supervisor'].includes(relation)))
      || source.sceneLabels && (Object.keys(source.sceneLabels).length > 64
        || Object.entries(source.sceneLabels).some(([code, label]) => !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,190}$/u.test(code)
          || !CorePageTextSchema.safeParse(label).success))) throw new Error('Agent任务来源须登记原页面、只读口和准确名称');
    seen.add(key);
  }
}

/** History admission uses only the explicit registered original reader. Ordinary
 * sources retain their previous gate; this never grants access to a mixed page. */
export function canReadAgentTaskSource(source: PlatformAgentTaskSource, pages: ReadonlyMap<string, CoreRegisteredPage<unknown>>,
  canAccess: (coreId: string, permissions: readonly { resource: string; action: string }[]) => boolean,
  canReadPage?: (page: CoreRegisteredPage<unknown>) => boolean) {
  const page = pages.get(corePageKey(source.coreId, source.pageId));
  if (!page) return false;
  const original = coreOriginalReadPage(pages, page);
  return original && canReadPage ? canReadPage(original) : page.definition.purpose !== 'original_read'
    && canAccess(source.coreId, page.definition.permissions);
}

export function visibleAgentTaskSources(sources: readonly PlatformAgentTaskSource[], pages: ReadonlyMap<string, CoreRegisteredPage<unknown>>,
  canAccess: (coreId: string, permissions: readonly { resource: string; action: string }[]) => boolean, chosen = '*',
  canReadPage?: (page: CoreRegisteredPage<unknown>) => boolean) {
  return sources.filter(source => (chosen === '*' || source.coreId === chosen) && canReadAgentTaskSource(source, pages, canAccess, canReadPage));
}

/** The same registered destination serves task lists and GUI return. A source
 * supplies only a reauthorized locator; it can never choose an arbitrary URL. */
export function agentTaskWorkspacePath(source: PlatformAgentTaskSource, value: CoreAiTaskWorkspaceReference,
  pages: ReadonlyMap<string, CoreRegisteredPage<unknown>>, presets: readonly AgentCapabilityPreset[],
  isCapabilityCurrent: (preset: AgentCapabilityPreset) => boolean): string {
  const reference = CoreAiTaskWorkspaceReferenceSchema.parse(value);
  const page = pages.get(corePageKey(source.coreId, source.pageId));
  if (!page || page.path.includes(':')) throw new Error('原任务页面未登记');
  const binding = reference.conversation?.capabilityPreset;
  const preset = binding && presets.find(item => item.coreId === source.coreId && item.coreId === binding.coreId && item.id === binding.presetId
    && item.configuration?.templateVersion === binding.templateVersion && item.configuration.templateDigest === binding.templateDigest
    && item.conversationScene?.code === reference.sceneCode && item.conversationScene.version === reference.sceneVersion);
  return preset && isCapabilityCurrent(preset) && reference.conversation
    ? `${agentCapabilityPath(preset)}&conversation=${encodeURIComponent(reference.conversation.conversationId)}&admission=${encodeURIComponent(reference.conversation.admissionKey)}&task=${encodeURIComponent(reference.taskId)}`
    : `${(coreOriginalReadPage(pages, page) ?? page).path}?taskId=${encodeURIComponent(reference.taskId)}`;
}

export type AgentRecentTaskLocator = { taskId: string; openedAt: string };
/** Only locators persist. Titles/status/body are reread using current authority. */
export function readAgentRecentTasks(storage: Storage | undefined, key: string): AgentRecentTaskLocator[] {
  const raw = storage?.getItem(key);
  if (!raw) return [];
  if (raw.length > 8192) throw new Error('最近任务定位无法读取');
  const values: unknown = JSON.parse(raw);
  if (!Array.isArray(values) || values.length > 20 || new Set(values.map(row => row?.taskId)).size !== values.length
    || values.some(row => !row || Object.keys(row).sort().join(',') !== 'openedAt,taskId'
      || typeof row.taskId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,190}$/u.test(row.taskId)
      || typeof row.openedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T/u.test(row.openedAt)
      || row.openedAt.length > 40 || !Number.isFinite(Date.parse(row.openedAt))
      || new Date(row.openedAt).toISOString() !== row.openedAt)) throw new Error('最近任务定位无法读取');
  return values;
}
