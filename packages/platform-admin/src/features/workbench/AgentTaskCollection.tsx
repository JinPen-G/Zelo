/** Optional original task hosts load their reader only when currently admitted.
 * A host without a task source remains usable and declares that absence. */
import { lazy, Suspense, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { usePlatformApplication } from '../../application-context';
import { useCoreSession } from '../../core/useCoreSession';
import { useLocale } from '../../app/locale';
import { Empty } from '../../components/ui';
import { QueryState } from '../../components/QueryState';
import { visibleAgentTaskSources } from './agent-task-sources';
import { useAdminRuntime, useAdminSession } from '../../runtime';
import { WorkspaceHeaderActiveContext } from '../../components/workspace/WorkspaceHeaderContext';
const Tasks = lazy(() => import('./AgentTasks').then(module => ({ default: module.AgentTasks })));

export function AgentTaskCollection(props: { view?: 'tasks' | 'attention' | 'recent'; chosen?: string; summary?: boolean }) {
  const options = usePlatformApplication(), cores = useCoreSession(), { locale } = useLocale();
  const runtime = useAdminRuntime(), session = useAdminSession(), location = useLocation(), active = useContext(WorkspaceHeaderActiveContext);
  const [visible, setVisible] = useState(!document.hidden);
  useEffect(() => { const change = () => setVisible(!document.hidden); document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change); }, []);
  const containers = useSyncExternalStore(runtime.subscribe, () => JSON.stringify((options.agentTaskSources ?? [])
    .map(source => [source.coreId, source.id, options.getCoreContainer?.(source.coreId, source.pageId)])));
  const sources = visibleAgentTaskSources(options.agentTaskSources ?? [], options.pages ?? new Map(), cores.canAccess, props.chosen, cores.canReadPage);
  const owner = JSON.stringify([runtime.currentSessionEpoch(), session.tenant?.tenantId, session.user, containers, location.key]);
  // Filters, cursors, selections and in-flight reads belong to this whole visible
  // collection. Retained tabs must not keep old scope or search text alive.
  if (!active || !visible || !session.sessionVerified || session.user?.isSaasAdmin) return null;
  return <QueryState loading={cores.isPending} error={cores.error} onRetry={cores.refetch}>
    {sources.length ? <Suspense fallback={<p className="agent-source-empty" role="status">{locale === 'en-US' ? 'Reading task entry…' : '正在读取任务入口…'}</p>}>
      <Tasks key={owner} {...props} />
    </Suspense> : <Empty description={locale === 'en-US' ? 'Agent tasks are not connected for this business scope' : '当前业务尚未接通 Agent 任务'} />}
  </QueryState>;
}
