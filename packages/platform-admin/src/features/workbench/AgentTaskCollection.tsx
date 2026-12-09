/** Optional original task hosts load their reader only when currently admitted.
 * A host without a task source remains usable and declares that absence. */
import { lazy, Suspense, useContext, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { usePlatformApplication } from '../../application-context';
import { useCoreSession } from '../../core/useCoreSession';
import { useLocale } from '../../app/locale';
import { Empty } from '../../components/ui';
import { QueryState } from '../../components/QueryState';
import { agentTaskSourcesForView, type AgentTaskCollectionView } from './agent-task-collection-scope';
import { useAdminRuntime, useAdminSession } from '../../runtime';
import { WorkspaceHeaderActiveContext } from '../../components/workspace/WorkspaceHeaderContext';
const Tasks = lazy(() => import('./AgentTasks').then(module => ({ default: module.AgentTasks })));

export function AgentTaskCollection({ view = 'tasks', chosen = '*', summary }: { view?: AgentTaskCollectionView; chosen?: string; summary?: boolean }) {
  const options = usePlatformApplication(), cores = useCoreSession(), { locale } = useLocale();
  const runtime = useAdminRuntime(), session = useAdminSession(), location = useLocation(), active = useContext(WorkspaceHeaderActiveContext);
  const [visibility, setVisibility] = useState({ shown: !document.hidden, revision: 0 });
  useEffect(() => { const change = () => setVisibility(previous => ({ shown: !document.hidden, revision: previous.revision + 1 })); document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change); }, []);
  const sources = agentTaskSourcesForView(options.agentTaskSources ?? [], options.pages ?? new Map(), cores, view, chosen);
  // Each source owns its container observation and retry. A failed getter must
  // not reset the other sources or turn a missing scope into a tenant query.
  const owner = JSON.stringify([runtime.currentSessionEpoch(), session.tenant?.tenantId, session.user, location.key, view, chosen, visibility.revision]);
  // Filters, cursors, selections and in-flight reads belong to this whole visible
  // collection. Retained tabs must not keep old scope or search text alive.
  if (!active || !visibility.shown || !session.sessionVerified || session.user?.isSaasAdmin) return null;
  return <QueryState loading={cores.isPending} error={cores.error} onRetry={cores.refetch}>
    {sources.length ? <Suspense fallback={<p className="agent-source-empty" role="status">{locale === 'en-US' ? 'Reading task entry…' : '正在读取任务入口…'}</p>}>
      <Tasks key={owner} view={view === 'home' ? 'tasks' : view} chosen={chosen} summary={summary} />
    </Suspense> : <Empty description={locale === 'en-US' ? 'Agent tasks are not connected for this business scope' : '当前业务尚未接通 Agent 任务'} />}
  </QueryState>;
}
