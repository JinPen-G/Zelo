/** The scope selector and task collection use the same current original readers.
 * A reader may be available without a business menu and grants no write access. */
import type { CoreRegisteredPage } from '@rental-os/core-contracts';
import type { useCoreSession } from '../../core/useCoreSession';
import { visibleAgentTaskSources, type PlatformAgentTaskSource } from './agent-task-sources';

export type AgentTaskCollectionView = 'home' | 'tasks' | 'attention' | 'recent';
type Access = Pick<ReturnType<typeof useCoreSession>, 'canAccess' | 'canReadPage'>;

export function agentTaskSourcesForView(sources: readonly PlatformAgentTaskSource[], pages: ReadonlyMap<string, CoreRegisteredPage<unknown>>,
  cores: Access, view: AgentTaskCollectionView, chosen = '*') {
  const candidates = view === 'home' || view === 'tasks' ? sources.filter(source => !source.relations?.includes('supervisor')) : sources;
  return visibleAgentTaskSources(candidates, pages, cores.canAccess, chosen, cores.canReadPage);
}

export function agentWorkbenchScopeCoreIds(menuCoreIds: readonly string[], sources: readonly PlatformAgentTaskSource[],
  pages: ReadonlyMap<string, CoreRegisteredPage<unknown>>, cores: Access, view: AgentTaskCollectionView | 'new') {
  const readers = view === 'new' ? [] : agentTaskSourcesForView(sources, pages, cores, view);
  return [...new Set([...menuCoreIds, ...readers.map(source => source.coreId)])].sort((left, right) => left.localeCompare(right));
}
