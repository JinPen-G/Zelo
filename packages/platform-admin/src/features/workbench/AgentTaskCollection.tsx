/** Optional original task hosts load their reader only when currently admitted.
 * Scope lookup failures retire only that source; retry starts a new read lifetime.
 * Child readers consume the captured container and scopeCurrent guard, never
 * call the host getter directly or reinterpret failure as a tenant-wide scope. */
import { lazy, Suspense, useContext, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { corePageText, type CoreSessionContext } from '@rental-os/core-contracts';
import { usePlatformApplication, type PlatformAdminApplicationOptions } from '../../application-context';
import { useCoreSession } from '../../core/useCoreSession';
import { useLocale } from '../../app/locale';
import { ActionButton, Alert, Button, Empty } from '../../components/ui';
import { QueryState } from '../../components/QueryState';
import { agentTaskContainerKeyForCore, visibleAgentTaskSources, type PlatformAgentTaskSource } from './agent-task-sources';
import { agentTaskSourcesForView, type AgentTaskCollectionView, type AgentTaskSourceBinding } from './agent-task-collection-scope';
import { supportsAgentTaskAttention } from './agent-task-attention-source';
import { useAdminRuntime, useAdminSession } from '../../runtime';
import { WorkspaceHeaderActiveContext } from '../../components/workspace/WorkspaceHeaderContext';
const Tasks = lazy(() => import('./AgentTasks').then(module => ({ default: module.AgentTasks })));
const Attention = lazy(() => import('./AgentTaskAttention').then(module => ({ default: module.AgentTaskAttention })));
const Recent = lazy(() => import('./AgentTaskRecent').then(module => ({ default: module.AgentTaskRecent })));
const Deliveries = lazy(() => import('./AgentTaskDeliveries').then(module => ({ default: module.AgentTaskDeliveries })));
export function AgentTaskCollection(props: { view?: AgentTaskCollectionView; chosen?: string; summary?: boolean }) {
  const options = usePlatformApplication(), cores = useCoreSession(), { locale } = useLocale();
  const runtime = useAdminRuntime(), session = useAdminSession(), location = useLocation(), active = useContext(WorkspaceHeaderActiveContext);
  const [visibility, setVisibility] = useState({ shown: !document.hidden, revision: 0 });
  useLayoutEffect(() => {
    // Keep every transition, including a batched hide/show pair. Returning to the
    // same visible value must still release the previous filters and readers.
    const changed = () => { const shown = !document.hidden;
      setVisibility(previous => ({ shown, revision: previous.revision + 1 })); };
    document.addEventListener('visibilitychange', changed);
    return () => document.removeEventListener('visibilitychange', changed);
  }, []);
  const chosen = props.chosen ?? '*', view = props.view ?? (props.summary ? 'home' : 'tasks');
  const home = view === 'home', mine = home || view === 'tasks';
  const requested = agentTaskSourcesForView(options.agentTaskSources ?? [], view)
    .filter(source => chosen === '*' || source.coreId === chosen);
  const sources = visibleAgentTaskSources(requested, options.pages ?? new Map(), cores.canAccess, chosen, cores.canReadPage);
  const requestedCores = new Set(requested.map(source => source.coreId));
  const unknown = cores.data?.cores.some(entry => requestedCores.has(entry.core.id) && entry.admission.state === 'unknown') === true;
  const english = locale === 'en-US';
  // A real workspace change advances the host's session epoch. The directory's
  // individual Core grants must not reset filters or unrelated source readers.
  const owner = JSON.stringify([runtime.currentSessionEpoch(), session.tenant?.tenantId, session.user,
    location.key, view, chosen, visibility.revision]);
  if (!active || !visibility.shown || !session.sessionVerified || !session.tenant?.tenantId || !session.user?.id
    || session.user.isSaasAdmin || session.user.mustChangePassword) return null;
  return <QueryState loading={cores.isPending} error={cores.error} onRetry={cores.refetch}>
    {unknown && <Alert type="warning" title={english ? 'Access to some original task sources could not be confirmed.' : '部分原任务来源的读取权限暂无法确认。'}
      action={<ActionButton variant="secondary" label={english ? 'Retry' : '重试'} disabled={cores.isFetching}
        onAction={() => cores.refetch({ throwOnError: true })} />} />}
    {sources.length ? <Suspense fallback={<p className="agent-source-empty" role="status">{locale === 'en-US' ? 'Reading task entry…' : '正在读取任务入口…'}</p>}>
      <CollectionReaders key={owner} scopeKey={owner} view={view} sources={sources} directory={cores.data} />
    </Suspense> : cores.data && !unknown && <Empty description={requested.length ? (english
      ? 'No original task source is available to this member in this scope' : '当前成员在此范围内没有可读取的原任务来源')
      : mine ? (english ? 'No source for My tasks is connected in this scope' : '当前范围尚未接入我的任务来源')
        : (english ? 'Agent tasks are not connected for this business scope' : '当前业务尚未接通 Agent 任务')} />}
  </QueryState>;
}

type SourceBinding = AgentTaskSourceBinding & { grant: string | undefined;
  getter: PlatformAdminApplicationOptions['getCoreContainer'] };
const sourceKey = (source: PlatformAgentTaskSource) => JSON.stringify([source.coreId, source.id]);

function CollectionReaders({ view, scopeKey, sources, directory }: { view: AgentTaskCollectionView; scopeKey: string;
  sources: readonly PlatformAgentTaskSource[]; directory?: CoreSessionContext }) {
  const options = usePlatformApplication(), runtime = useAdminRuntime(), { locale } = useLocale();
  const english = locale === 'en-US';
  const [, retryScopes] = useState(0);
  const mounted = useRef(false), activeBindings = useRef<ReadonlySet<SourceBinding>>(new Set());
  // Keep a failed source retired across descriptor refreshes. Only explicit
  // retry may start a new scope generation.
  const failedScopes = useRef(new Set<string>());
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const containers = useSyncExternalStore(runtime.subscribe, () => JSON.stringify(sources.map(source => {
    if (failedScopes.current.has(sourceKey(source))) return null;
    try {
      const coreScope = directory?.cores.find(entry => entry.core.id === source.coreId)?.core.scope;
      const key = agentTaskContainerKeyForCore(coreScope, options.getCoreContainer?.(source.coreId, source.pageId));
      if (key === null) throw new Error('Core container does not match its registered scope');
      const bound = [...activeBindings.current].find(binding => binding.source === source);
      if (!bound || bound.containerKey === key && bound.getter === options.getCoreContainer) return key;
    } catch { /* A transient failed sample also ends the previous lifetime. */ }
    // External-store notifications may observe A -> unavailable/B -> A before
    // React commits. Latch the invalidation at the first sample, so a later
    // successful getter cannot restore the old page or in-flight navigation.
    failedScopes.current.add(sourceKey(source));
    return null;
  })));
  // null is unavailable, distinct from the valid tenant-level empty container.
  // Do not retain a failed source's former scope or query generation.
  const containerKeys: Array<string | null> = JSON.parse(containers);
  const [previous, setPrevious] = useState<{ counter: number; bindings: SourceBinding[] }>({ counter: 0, bindings: [] });
  let counter = previous.counter;
  const bindings = sources.flatMap((source, index) => {
    const containerKey = containerKeys[index];
    if (containerKey === null || failedScopes.current.has(sourceKey(source))) return [];
    const old = previous.bindings.find(binding => binding.source === source);
    const grant = JSON.stringify(directory?.cores.find(entry => entry.core.id === source.coreId));
    if (old && old.grant === grant && old.containerKey === containerKey && old.getter === options.getCoreContainer) return [old];
    const getter = options.getCoreContainer;
    const binding: SourceBinding = { source, grant, containerKey, getter, generation: ++counter,
      container: containerKey ? JSON.parse(containerKey) : undefined,
      scopeCurrent() {
        if (!mounted.current || !activeBindings.current.has(binding) || failedScopes.current.has(sourceKey(source))) return false;
        try {
          const coreScope = directory?.cores.find(entry => entry.core.id === source.coreId)?.core.scope;
          if (agentTaskContainerKeyForCore(coreScope, getter?.(source.coreId, source.pageId)) === containerKey && coreScope) return true;
        }
        catch { /* Unavailable is never the legitimate tenant-level empty scope. */ }
        // Mark synchronously so concurrent replies fail closed. Notify after
        // render/event completion; the failed source alone loses its readers.
        failedScopes.current.add(sourceKey(source));
        queueMicrotask(() => { if (mounted.current) retryScopes(value => value + 1); });
        return false;
      } };
    return [binding];
  });
  const changed = bindings.length !== previous.bindings.length || bindings.some((binding, index) => binding !== previous.bindings[index]);
  // A returning source gets a new generation even if its old grant is restored;
  // the previous page and any query still in memory cannot be reused.
  if (changed) setPrevious({ counter, bindings });
  const readers = changed ? bindings : previous.bindings;
  activeBindings.current = new Set(readers);
  const failures = sources.filter((source, index) => containerKeys[index] === null || failedScopes.current.has(sourceKey(source)));
  return <>
    {failures.map(source => <Alert key={`${source.coreId}:${source.id}`} type="warning"
      title={`${directory?.cores.find(entry => entry.core.id === source.coreId)?.core.name ?? source.coreId} · ${corePageText(source.label, locale)}`}
      description={english ? 'The business scope for this source changed or could not be read.' : '此任务来源的业务范围已变化或暂无法读取。'}
      action={<Button onClick={() => { failedScopes.current.delete(sourceKey(source)); retryScopes(value => value + 1); }}>{english ? 'Retry' : '重试'}</Button>} />)}
    {readers.length > 0 && (view === 'attention' ? <Attention scopeKey={scopeKey} readers={readers} />
      : view === 'recent' ? <Recent scopeKey={scopeKey} readers={readers} />
      : view === 'tasks' ? <Tasks scopeKey={scopeKey} readers={readers} /> : <>
    {readers.some(({ source }) => supportsAgentTaskAttention(source)) && <Suspense fallback={null}><section aria-label={english ? 'Needs attention' : '需要你决定'}>
      <div className="agent-section-heading"><h3>{english ? 'Needs attention' : '需要你决定'}</h3>
        <Link to="/agent?view=attention">{english ? 'View all' : '查看全部'}</Link></div>
      <Attention scopeKey={`preview:${scopeKey}`} readers={readers} preview />
    </section></Suspense>}
    <section aria-label={english ? 'In progress' : '正在推进'}>
      <div className="agent-section-heading"><h3>{english ? 'In progress' : '正在推进'}</h3>
        <Link to="/agent?view=tasks">{english ? 'My tasks' : '我的任务'}</Link></div>
      <Tasks scopeKey={scopeKey} readers={readers} summary />
      <Suspense fallback={null}>
        <Recent scopeKey={scopeKey} readers={readers} preview />
      </Suspense>
    </section>
    <Deliveries scopeKey={scopeKey} readers={readers} />
    </>)}
  </>;
}
