/** A registered original-read page can resolve one pending item. The URL never
 * supplies work data, and this route never mounts approval or execution controls. */
import { useContext, useEffect, useId, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { corePageKey, corePageText } from '@rental-os/core-contracts';
import { aiTaskAttentionOriginals, type AiTaskAttentionItem, type AiTaskAttentionOriginal } from '@rental-os/platform-contracts';
import { PlatformApplicationContext } from '../application-context';
import { useLocale } from '../app/locale';
import { QueryState } from '../components/QueryState';
import { Alert, Button, DataTableText, ListSection } from '../components/ui';
import { agentTaskAttentionLabels, agentTaskAttentionPage, isUnexpiredAgentTaskAttention, parseAgentTaskAttentionLocator,
  readAgentTaskAttention, supportsAgentTaskAttention, type AgentAttentionSource, type AgentTaskAttentionLocator } from '../features/workbench/agent-task-attention-source';
import { agentTaskContainerKeyForCore, canReadAgentTaskSource } from '../features/workbench/agent-task-sources';
import { useAgentTaskReadExpiry } from '../features/workbench/useAgentTaskReadExpiry';
import { useAdminRuntime, useAdminSession } from '../runtime';
import { CorePage, useCorePageHost } from './CorePage';
import { useCoreSession } from './useCoreSession';
import { useOriginalTaskReadRecorder } from './useOriginalTaskReadRecorder';

const attentionIdentityTokens = new WeakMap<object, number>();
let nextAttentionIdentityToken = 0;
function attentionIdentityToken(value: object | undefined): number {
  if (!value) return 0;
  let token = attentionIdentityTokens.get(value);
  if (token === undefined) { token = ++nextAttentionIdentityToken; attentionIdentityTokens.set(value, token); }
  return token;
}

export function OriginalTaskAttentionRoute({ search, routeCurrent }: { search: string; routeCurrent: () => boolean }) {
  const app = useContext(PlatformApplicationContext), host = useCorePageHost(), cores = useCoreSession();
  const runtime = useAdminRuntime(), session = useAdminSession(), { locale } = useLocale();
  const en = locale === 'en-US', text = (zh: string, english: string) => en ? english : zh;
  const [scopeRetry, setScopeRetry] = useState(0);
  const [, refreshScopeFailure] = useState(0);
  const locator = parseAgentTaskAttentionLocator(new URLSearchParams(search));
  const { page, pages } = host;
  const source = locator && app?.agentTaskSources?.find(value => value.coreId === locator.scope.coreId && value.id === locator.sourceId);
  const registered = source && pages.get(corePageKey(source.coreId, source.pageId));
  const sourceGeneration = source && supportsAgentTaskAttention(source) ? JSON.stringify([
    attentionIdentityToken(source), attentionIdentityToken(source.readAttention), attentionIdentityToken(source.attentionKinds),
    source.coreId, source.id, source.pageId, source.attentionKinds, source.approvalWhileRunning, source.relations ?? [],
  ]) : '';
  const registeredGeneration = registered ? JSON.stringify([attentionIdentityToken(registered), registered.path,
    registered.definition.purpose, registered.definition.permissions]) : '';
  const routePageGeneration = JSON.stringify([attentionIdentityToken(page), page.path,
    page.definition.purpose, page.definition.permissions]);
  const coreScope = cores.data?.cores.find(entry => entry.core.id === locator?.scope.coreId)?.core.scope;
  const container = locator ? agentTaskContainerKeyForCore(coreScope, locator.scope.container) : null;
  const epoch = runtime.currentSessionEpoch(), tenantId = session.tenant?.tenantId, subjectId = session.user?.id;
  const member = JSON.stringify(session.user);
  const identity = JSON.stringify([host.lifetimeKey, search, epoch, tenantId, member, registered?.key, sourceGeneration,
    registeredGeneration, routePageGeneration, coreScope, scopeRetry]);
  const scopeFailure = useRef<{ identity: string; reason?: 'unavailable' | 'changed' }>({ identity });
  if (scopeFailure.current.identity !== identity) scopeFailure.current = { identity };
  const retireScope = (reason: 'unavailable' | 'changed', rendering = false) => {
    if (scopeFailure.current.identity !== identity) return false;
    if (scopeFailure.current.reason) return false;
    scopeFailure.current.reason = reason;
    if (!rendering) queueMicrotask(() => refreshScopeFailure(value => value + 1));
    return false;
  };
  let scopeRead: { key: string; failure?: undefined } | { key?: undefined; failure: 'unavailable' | 'changed' } = container === null
    ? { failure: 'changed' } : { key: container };
  if (locator && source && registered && app) {
    if (container === null) scopeRead = { failure: 'changed' };
    else if (scopeFailure.current.reason) scopeRead = { failure: scopeFailure.current.reason };
    else try {
      const key = agentTaskContainerKeyForCore(coreScope, app.getCoreContainer?.(source.coreId, source.pageId));
      if (key === null) { retireScope('unavailable', true); scopeRead = { failure: 'unavailable' }; }
      else if (key === container) scopeRead = { key };
      else { retireScope('changed', true); scopeRead = { failure: 'changed' }; }
    } catch { retireScope('unavailable', true); scopeRead = { failure: 'unavailable' }; }
  }
  const baseCurrent = () => {
    try {
      // Retry or registration replacement creates another locator lifetime.
      // A callback captured by the retired reader must neither accept a late
      // answer nor latch a failure against the new reader.
      if (scopeFailure.current.identity !== identity || !locator || !source || !registered || !app || app.pages !== pages || !routeCurrent() || document.hidden
        || runtime.currentSessionEpoch() !== epoch || !tenantId || !subjectId || locator.scope.tenantId !== tenantId
        || locator.scope.coreId !== page.coreId || pages.get(registered.key) !== registered || !app.agentTaskSources?.includes(source)
        || !supportsAgentTaskAttention(source) || !source.attentionKinds.includes(locator.original.kind)
        || !cores.isCurrent(source.coreId)
        || agentTaskAttentionPage(source, pages) !== page
        || !canReadAgentTaskSource(source, pages, cores.canAccess, cores.canReadPage)) return false;
      const now = runtime.getSession();
      return Boolean(now.sessionVerified && now.tenant?.tenantId === tenantId && now.user?.id === subjectId
        && !now.user.isSaasAdmin && !now.user.mustChangePassword && JSON.stringify(now.user) === member);
    } catch { return false; }
  };
  const current = () => {
    if (container === null || scopeFailure.current.reason || !baseCurrent() || !app || !source || !coreScope) return false;
    try {
      const key = agentTaskContainerKeyForCore(coreScope, app.getCoreContainer?.(source.coreId, source.pageId));
      if (key === null) return retireScope('unavailable');
      if (container === key) return true;
      return retireScope('changed');
    } catch { /* A failed host scope read retires this locator generation. */ }
    return retireScope('unavailable');
  };
  return <CorePage title={en ? 'Original work item' : '原待处理事项'}>
    {locator && source && registered && supportsAgentTaskAttention(source) && baseCurrent() && !scopeRead.failure && scopeRead.key === container
      ? <AttentionReader key={identity} identity={identity} locator={locator} source={source} current={current} onHistory={() => {
          if (current()) host.navigate(`${page.path}?taskId=${encodeURIComponent(locator.taskId)}`);
        }} openTaskCenter={registered !== page && cores.canAccess(registered.coreId, registered.definition.permissions) ? () => {
          if (current() && cores.canAccess(registered.coreId, registered.definition.permissions))
            host.navigate(`${registered.path}?taskId=${encodeURIComponent(locator.taskId)}`);
        } : undefined} />
      : locator && source && registered && supportsAgentTaskAttention(source) && baseCurrent() && scopeRead.failure === 'unavailable'
        ? <Alert type="warning" title={text('任务来源范围暂无法读取。', 'The task source scope is temporarily unavailable.')}
          action={<Button onClick={() => setScopeRetry(value => value + 1)}>{text('重试', 'Retry')}</Button>} />
        : <Alert type="warning" title={en ? 'This original item is unavailable in the current scope.' : '当前范围无法查看此原事项。'} />}
  </CorePage>;
}

type AttentionRead = { matched?: { task: AiTaskAttentionItem['task']; original: AiTaskAttentionOriginal; originalUntil: number };
  incomplete: boolean; until: number };

function AttentionReader({ identity, locator, source, current, onHistory, openTaskCenter }: {
  identity: string; locator: AgentTaskAttentionLocator; source: AgentAttentionSource; current(): boolean; onHistory(): void; openTaskCenter?(): void;
}) {
  const host = useCorePageHost(), runtime = useAdminRuntime(), client = useQueryClient(), { locale } = useLocale(), en = locale === 'en-US';
  const recordRead = useOriginalTaskReadRecorder(host.page.coreId, host.page.definition.id);
  const [expiryTick, setExpiryTick] = useState(0);
  const reader = useId();
  const queryKey = ['original-task-attention-locator', reader, identity];
  const query = useQuery<AttentionRead>({
    queryKey,
    retry: false, gcTime: 0, networkMode: 'always', refetchOnMount: 'always', refetchOnWindowFocus: 'always',
    meta: { liveRefresh: false },
    queryFn: async ({ signal }) => {
      const active = AbortSignal.any([signal, runtime.currentSessionSignal()]);
      const output = await readAgentTaskAttention(source, { taskId: locator.taskId }, active, current);
      const record = output.records.find(({ item }) => item.task.taskId === locator.taskId && item.task.revision === locator.taskRevision);
      const expiredOnArrival = !!record && record.until <= performance.now();
      const item = expiredOnArrival ? undefined : record?.item;
      const originalWindow = record?.originals.find(({ original }) => original.kind === locator.original.kind
        && original.id === locator.original.id && original.revision === locator.original.revision);
      const original = item && originalWindow && aiTaskAttentionOriginals(item).find(value => value.kind === locator.original.kind
        && value.id === locator.original.id && value.revision === locator.original.revision
        && isUnexpiredAgentTaskAttention(value, originalWindow.until));
      return { matched: item && original && originalWindow ? { task: item.task, original, originalUntil: originalWindow.until } : undefined,
        incomplete: output.page.incomplete || expiredOnArrival,
        until: item && original && record ? record.until : output.until };
    },
  });
  const read = query.isSuccess ? query.data : undefined;
  const expired = read !== undefined && read.until <= performance.now();
  const value = read && !expired && !query.isFetching && current() ? read : undefined;
  const match = value?.matched && isUnexpiredAgentTaskAttention(value.matched.original, value.matched.originalUntil) ? value.matched : undefined;
  const expiresAt = match?.original.expiresAt;
  useAgentTaskReadExpiry(Math.min(read?.until ?? Infinity, read?.matched?.originalUntil ?? Infinity), () => {
    const latest = client.getQueryState<AttentionRead>(queryKey);
    if (current() && navigator.onLine && read && read.until > performance.now()
      && latest?.status === 'success' && latest.fetchStatus === 'idle' && latest.data === read && latest.data.matched)
      void query.refetch({ cancelRefetch: false });
  });
  useEffect(() => {
    const deadline = match?.originalUntil;
    if (!expiresAt || deadline === undefined || !Number.isFinite(deadline)) return;
    const timer = window.setTimeout(() => setExpiryTick(tick => tick + 1),
      Math.min(2147483647, Math.max(1, Math.ceil(deadline - performance.now()))));
    return () => window.clearTimeout(timer);
  }, [expiresAt, match?.originalUntil, expiryTick]);
  useEffect(() => {
    if (value && value.until > performance.now() && match
      && isUnexpiredAgentTaskAttention(match.original, match.originalUntil) && current()) {
      recordRead(match.task.taskId, () => {
        const latest = client.getQueryState<AttentionRead>(queryKey);
        return current() && value.until > performance.now() && isUnexpiredAgentTaskAttention(match.original, match.originalUntil)
          && latest?.status === 'success' && latest.fetchStatus === 'idle' && latest.data === value;
      });
    }
  }, [value, match, current, recordRead]);
  const retry = () => { if (current()) return query.refetch(); };
  return <>
    <Button onClick={onHistory}>{en ? 'View original task record' : '查看原任务记录'}</Button>
    <QueryState loading={query.isPending || query.isFetching} error={query.error} onRetry={retry}>
      {match && <ListSection title={agentTaskAttentionLabels[match.original.kind][en ? 1 : 0]}>
        <DataTableText primary={source.sceneLabels?.[match.task.sceneCode] ? corePageText(source.sceneLabels[match.task.sceneCode], locale)
          : match.task.sceneCode} secondary={`${en ? 'Task' : '任务'} ${match.task.taskId}`} />
        <p>{en ? 'Original item' : '原事项'} {match.original.id} · {en ? 'Revision' : '修订'} {match.original.revision}
          {expiresAt && ` · ${en ? 'Due' : '截止'} ${new Date(expiresAt).toLocaleString(locale)}`}</p>
        {openTaskCenter && <Button onClick={() => {
          const latest = client.getQueryState<AttentionRead>(queryKey);
          if (current() && value && latest?.status === 'success' && latest.fetchStatus === 'idle' && latest.data === value
            && value.until > performance.now() && isUnexpiredAgentTaskAttention(match.original, match.originalUntil)) openTaskCenter();
        }}>{en ? 'View this task in the task center' : '在任务中心查看此任务'}</Button>}
      </ListSection>}
      {!query.error && query.isFetching && !query.isPending && <p role="status">{en ? 'Checking the original item…' : '正在重新核对原事项…'}</p>}
      {expired && current() && !query.isFetching && <Alert type="warning" title={en ? 'The last check has expired.' : '上次核对已到期。'}
        action={<Button onClick={retry}>{en ? 'Check again' : '重新核对'}</Button>} />}
      {value && !match && (value.incomplete ? <Alert type="warning"
        title={en ? 'The original item could not be verified.' : '原事项暂时无法核对。'}
        action={<Button onClick={retry}>{en ? 'Retry' : '重试'}</Button>} />
        : <Alert type="warning" title={en ? 'This item is no longer open at the linked revision.' : '此原事项已处理、失效或修订发生变化。'} />)}
    </QueryState>
  </>;
}
