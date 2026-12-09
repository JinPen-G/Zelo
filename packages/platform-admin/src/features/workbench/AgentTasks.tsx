/** Original task collections with independent source failures and cursors.
 * No writes/approval inference: opening resolves the original turn or GUI.
 * Only bounded recent locators persist; every title and status is reread. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Dayjs } from 'dayjs';
import { useNavigate } from 'react-router-dom';
import { corePageKey, corePageText } from '@rental-os/core-contracts';
import { CoreAiTaskWorkspaceReferenceSchema } from '@rental-os/core-contracts/ai';
import { AI_TASK_STATUSES_DRAFT, isAiTaskMetadataPage, type AiTaskMetadataQueryDraft, type AiTaskStatusDraft } from '@rental-os/platform-contracts';
import { usePlatformApplication } from '../../application-context';
import { useAdminRuntime, useAdminSession } from '../../runtime';
import { useCoreSession } from '../../core/useCoreSession';
import { useLocale } from '../../app/locale';
import { ActionButton, Alert, Button, DataTableStatus, DataTableText, DatePicker, Empty, ListFilterBar, ListFilterItem, ListSection, SearchField, Select, Table } from '../../components/ui';
import { QueryState } from '../../components/QueryState';
import { useAgentCapabilityDirectory } from './useAgentCapabilities';
import { agentTaskContainerKeyForCore, agentTaskWorkspacePath, canReadAgentTaskSource, readAgentRecentTasks, type AgentRecentTaskLocator, type PlatformAgentTaskSource } from './agent-task-sources';
import { agentRecentTaskKey } from './agent-task-recent-locators';
import { agentTaskSourcesForView } from './agent-task-collection-scope';

type TaskView = 'tasks' | 'attention' | 'recent';
type TaskRow = import('@rental-os/platform-contracts').AiTaskMetadataPageDraft['items'][number];
const accessDenied = (error: unknown) => {
  const failure = error as { code?: unknown; message?: unknown; response?: { status?: number; data?: { code?: string } } } | null;
  return [401, 403].includes(failure?.response?.status ?? 0) || [failure?.code, failure?.message, failure?.response?.data?.code]
    .some(code => code === 'AI_ACCESS_DENIED' || code === 'AI_SCOPE_CHANGED');
};
const attention: readonly AiTaskStatusDraft[] = ['waiting_input', 'waiting_confirmation', 'waiting_external', 'cancel_requested', 'partially_succeeded', 'failed'];
const labels: Record<AiTaskStatusDraft, [string, string]> = {
  queued: ['已登记', 'Registered'], running: ['运行中', 'Running'], waiting_input: ['等待补充', 'Awaiting input'],
  waiting_confirmation: ['等待确认', 'Awaiting confirmation'], waiting_external: ['等待外部核对', 'Awaiting external result'],
  cancel_requested: ['取消已请求', 'Cancellation requested'], cancelled: ['已取消', 'Cancelled'], succeeded: ['已完成', 'Completed'],
  partially_succeeded: ['部分完成', 'Partly completed'], failed: ['失败', 'Failed'],
};
const tones = { queued: 'neutral', running: 'active', waiting_input: 'warning', waiting_confirmation: 'warning',
  waiting_external: 'info', cancel_requested: 'info', cancelled: 'neutral', succeeded: 'success', partially_succeeded: 'warning', failed: 'error' } as const;

export function AgentTasks({ view = 'tasks', chosen = '*', summary = false }: { view?: TaskView; chosen?: string; summary?: boolean }) {
  const options = usePlatformApplication(), cores = useCoreSession(), { locale } = useLocale();
  const text = (zh: string, en: string) => locale === 'en-US' ? en : zh;
  const [draft, setDraft] = useState(''), [query, setQuery] = useState(''), [status, setStatus] = useState<AiTaskStatusDraft | 'all'>('all');
  const [period, setPeriod] = useState<[Dayjs, Dayjs] | null>(null), [rangeError, setRangeError] = useState(false);
  const allowedStatuses = view === 'attention' ? attention : AI_TASK_STATUSES_DRAFT;
  const selectedStatus = status !== 'all' && allowedStatuses.includes(status) ? status : 'all';
  const sources = agentTaskSourcesForView(options.agentTaskSources ?? [], options.pages ?? new Map(), cores, view, chosen);
  const filter: AiTaskMetadataQueryDraft = { ...(query ? { query } : {}),
    ...(selectedStatus !== 'all' ? { status: selectedStatus } : view === 'attention' ? { statuses: attention } : {}),
    ...(period ? { createdFrom: period[0].toISOString(), createdBefore: period[1].toISOString() } : {}) };
  return <QueryState loading={cores.isPending} error={cores.error} onRetry={cores.refetch}>
    {!summary && <ListFilterBar>
      <ListFilterItem label={text('任务搜索', 'Search tasks')} width="search" active={Boolean(query)}>
        <SearchField label={text('搜索任务编号或场景', 'Search task ID or scene')} placeholder={text('任务编号或场景', 'Task ID or scene')}
          value={draft} onValueChange={value => setDraft(value.slice(0, 160))} onSearch={value => setQuery(value.trim().slice(0, 160))}
          onClear={() => { setDraft(''); setQuery(''); }} />
      </ListFilterItem>
      <ListFilterItem label={text('创建时间', 'Created')} width="dateRange" active={period !== null}>
        <DatePicker.RangePicker showTime allowClear value={period} placeholder={[text('开始时间（含）', 'From (inclusive)'), text('结束时间（不含）', 'Before (exclusive)')]}
          onChange={value => {
            if (!value) { setPeriod(null); setRangeError(false); return; }
            if (!value[0]?.isValid() || !value[1]?.isValid() || value[1].valueOf() <= value[0].valueOf()) { setPeriod(null); setRangeError(true); return; }
            setPeriod([value[0], value[1]]); setRangeError(false);
          }} />
      </ListFilterItem>
      <ListFilterItem label={text('任务状态', 'Task status')} active={selectedStatus !== 'all'}>
        <Select aria-label={text('任务状态', 'Task status')} value={selectedStatus} onChange={value => setStatus(value as typeof status)}
          options={[{ value: 'all', label: text(view === 'attention' ? '需要跟进的状态' : '全部状态', view === 'attention' ? 'Needs follow-up' : 'All statuses') },
            ...allowedStatuses.map(value => ({ value, label: text(...labels[value]) }))]} />
      </ListFilterItem>
    </ListFilterBar>}
    {rangeError ? <Alert type="warning" title={text('请选择完整时间范围，结束时间须晚于开始时间', 'Choose a complete range with the end after the start')} />
      : sources.length ? sources.map(source => <TaskSource key={JSON.stringify([source.coreId, source.id, view, summary])}
      source={source} view={view} summary={summary} filter={filter} />)
      : <Empty description={text('当前范围尚未接入原 Agent 任务来源', 'Original Agent tasks are not connected in this scope')} />}
  </QueryState>;
}

function TaskSource({ source, ...props }: { source: PlatformAgentTaskSource; view: TaskView; summary: boolean; filter: AiTaskMetadataQueryDraft }) {
  const options = usePlatformApplication(), runtime = useAdminRuntime(), session = useAdminSession(), cores = useCoreSession(), { locale } = useLocale();
  const owner = JSON.stringify([runtime.currentSessionEpoch(), session.tenant?.tenantId, session.user, source.coreId, source.id]);
  const coreScope = cores.data?.cores.find(entry => entry.core.id === source.coreId)?.core.scope;
  const [retryRevision, setRetryRevision] = useState(0), [, invalidateScope] = useState(0);
  const failedOwner = useRef<string | undefined>(undefined), mounted = useRef(false);
  const descriptor = useRef({ source, getter: options.getCoreContainer, revision: 0 });
  if (descriptor.current.source !== source || descriptor.current.getter !== options.getCoreContainer)
    descriptor.current = { source, getter: options.getCoreContainer, revision: descriptor.current.revision + 1 };
  const generation = descriptor.current.revision;
  const bound = useRef<{ owner: string; generation: number; containerKey: string } | null>(null);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; bound.current = null; }; }, []);
  const failScope = () => {
    if (failedOwner.current !== owner) {
      failedOwner.current = owner;
      queueMicrotask(() => { if (mounted.current) invalidateScope(value => value + 1); });
    }
    return null;
  };
  const readContainer = (): string | null => {
    if (failedOwner.current === owner) return null;
    try {
      const key = agentTaskContainerKeyForCore(coreScope, options.getCoreContainer?.(source.coreId, source.pageId));
      if (key === null) return failScope();
      // A changed/failed sample retires an existing read even if another store
      // notification returns the original value before React commits.
      if (bound.current?.owner === owner && bound.current.generation === generation && bound.current.containerKey !== key) return failScope();
      return key;
    } catch { return failScope(); }
  };
  const containerKey = useSyncExternalStore(runtime.subscribe, readContainer, readContainer);
  const binding = useMemo(() => containerKey === null ? null : ({ owner, generation, containerKey }), [owner, generation, containerKey, retryRevision]);
  bound.current = binding;
  const scopeCurrent = () => binding !== null && mounted.current && bound.current === binding && descriptor.current.revision === generation
    && failedOwner.current !== owner && cores.isCurrent(source.coreId) && readContainer() === containerKey;
  const sourceTitle = `${cores.data?.cores.find(entry => entry.core.id === source.coreId)?.core.name ?? source.coreId} · ${corePageText(source.label, locale)}`;
  const key = JSON.stringify([owner, containerKey, generation, retryRevision, props.filter, cores.data?.cores.find(entry => entry.core.id === source.coreId)]);
  // Original read ports reauthorize history in its own scope. New-business
  // readiness is not a history permission and must not block these reads.
  return <ListSection title={sourceTitle}>{containerKey === null
    ? <Alert type="warning" title={locale === 'en-US' ? 'The business scope for this task source is unavailable' : '此任务来源的业务范围暂不可读取'}
      action={<Button onClick={() => { failedOwner.current = undefined; bound.current = null; setRetryRevision(value => value + 1); }}>
        {locale === 'en-US' ? 'Retry' : '重试'}</Button>} />
    : <TaskResults key={key} source={source} {...props} containerKey={containerKey} readKey={key} scopeCurrent={scopeCurrent} />}</ListSection>;
}

function TaskResults({ source, view, summary, filter, containerKey, readKey, scopeCurrent }: {
  source: PlatformAgentTaskSource; view: TaskView; summary: boolean; filter: AiTaskMetadataQueryDraft;
  containerKey: string; readKey: string; scopeCurrent: () => boolean;
}) {
  const options = usePlatformApplication(), runtime = useAdminRuntime(), session = useAdminSession(), cores = useCoreSession();
  const client = useQueryClient();
  const capabilities = useAgentCapabilityDirectory(), navigate = useNavigate(), { locale } = useLocale();
  const text = (zh: string, en: string) => locale === 'en-US' ? en : zh;
  const epoch = runtime.currentSessionEpoch(), page = options.pages!.get(corePageKey(source.coreId, source.pageId))!;
  const identity = JSON.stringify([session.tenant?.tenantId, session.user]);
  const lifetime = useRef(false), opening = useRef<AbortController | null>(null);
  const rejection = useRef(0);
  useLayoutEffect(() => { lifetime.current = true; return () => { lifetime.current = false; opening.current?.abort(); }; }, []);
  const current = () => {
    try {
      const now = runtime.getSession();
      return scopeCurrent() && lifetime.current && !document.hidden && epoch === runtime.currentSessionEpoch() && now.sessionVerified && !now.user?.isSaasAdmin
      && now.user?.id === session.user?.id && now.tenant?.tenantId === session.tenant?.tenantId
      && identity === JSON.stringify([now.tenant?.tenantId, now.user])
      && options.pages?.get(page.key) === page
      && options.agentTaskSources?.includes(source) === true
      && canReadAgentTaskSource(source, options.pages!, cores.canAccess, cores.canReadPage);
    } catch { return false; }
  };
  const recentKey = agentRecentTaskKey(session.tenant?.tenantId, session.user?.id, source, containerKey);
  const [recent, setRecent] = useState<AgentRecentTaskLocator[]>([]), [recentError, setRecentError] = useState(false);
  const [visible, setVisible] = useState({ shown: !document.hidden, revision: 0 });
  const [position, setPosition] = useState({ page: 0, cursors: [undefined] as Array<string | undefined> });
  const [openingId, setOpeningId] = useState<string | null>(null), [openError, setOpenError] = useState(false);
  const [withdrawn, setWithdrawn] = useState(false);
  useEffect(() => {
    const load = () => { try { setRecent(readAgentRecentTasks(window.localStorage, recentKey)); setRecentError(false); }
      catch { setRecent([]); setRecentError(true); } };
    load();
    const storage = (event: StorageEvent) => { if (event.key === recentKey) load(); };
    const visibility = () => { opening.current?.abort(); setVisible(previous => ({ shown: !document.hidden, revision: previous.revision + 1 })); };
    window.addEventListener('storage', storage); document.addEventListener('visibilitychange', visibility);
    return () => { window.removeEventListener('storage', storage); document.removeEventListener('visibilitychange', visibility); };
  }, [recentKey]);
  const limit = summary && view !== 'recent' ? 5 : 20;
  const relations = source.relations ?? ['initiator'];
  const ownerOnly = relations.length === 1 && relations[0] === 'initiator';
  const command: AiTaskMetadataQueryDraft = { ...filter, limit, ...(ownerOnly && session.user?.id ? { initiatorId: session.user.id } : {}),
    ...(position.cursors[position.page] ? { cursor: position.cursors[position.page] } : {}),
    ...(view === 'recent' && recent.length ? { taskIds: recent.map(row => row.taskId) } : {}) };
  const queryKey = ['agent-original-tasks', readKey, source.coreId, source.id, view, command, visible.revision];
  const query = useQuery({ queryKey,
    enabled: visible.shown && (view !== 'recent' || recent.length > 0 && !recentError), retry: false, gcTime: 0, staleTime: 0,
    refetchOnWindowFocus: 'always', refetchOnReconnect: false, refetchInterval: false, meta: { liveRefresh: false },
    queryFn: async ({ signal }) => {
      const active = AbortSignal.any([signal, runtime.currentSessionSignal()]);
      const generation = rejection.current;
      if (active.aborted || !current()) throw new DOMException('原任务读取已失效', 'AbortError');
      const result = await source.list(command, active, current);
      if (active.aborted || !current() || generation !== rejection.current) throw new DOMException('旧任务结果不能进入当前范围', 'AbortError');
      if (!isAiTaskMetadataPage(result, command) || result.nextCursor && position.cursors.includes(result.nextCursor)) throw Error('原任务摘要无法核实');
      setWithdrawn(false);
      return result;
    } });
  const rows = current() && !withdrawn && !query.error && !(view === 'recent' && recentError) ? [...(query.data?.items ?? [])] : [];
  if (view === 'recent') rows.sort((a, b) => recent.findIndex(row => row.taskId === a.taskId) - recent.findIndex(row => row.taskId === b.taskId));
  const title = (row: TaskRow) => source.sceneLabels?.[row.sceneCode] ? corePageText(source.sceneLabels[row.sceneCode], locale) : row.sceneCode;
  const open = async (row: TaskRow) => {
    if (opening.current || !current() || !rows.some(item => item.taskId === row.taskId && item.revision === row.revision))
      throw new DOMException('原任务入口已失效，请重新读取', 'AbortError');
    const controller = new AbortController(); opening.current = controller; setOpeningId(row.taskId); setOpenError(false);
    const active = AbortSignal.any([controller.signal, runtime.currentSessionSignal()]);
    const rowCurrent = () => { const cached = client.getQueryState<import('@rental-os/platform-contracts').AiTaskMetadataPageDraft>(queryKey);
      return current() && !active.aborted && !withdrawn && cached?.status === 'success' && !cached.error
        && cached.data?.items.some(item => item.taskId === row.taskId && JSON.stringify(item) === JSON.stringify(row)) === true; };
    try {
      if (!rowCurrent()) throw Error('原任务入口已失效');
      const reference = CoreAiTaskWorkspaceReferenceSchema.parse(await source.workspace(row.taskId, active, rowCurrent));
      if (!rowCurrent() || reference.taskId !== row.taskId || reference.sceneCode !== row.sceneCode || reference.sceneVersion !== row.sceneVersion)
        throw Error('原任务定位已变化');
      const target = agentTaskWorkspacePath(source, reference, options.pages!, capabilities.data, capabilities.isCurrent);
      // Current registration owns the fallback; a model/source cannot supply a URL.
      if (options.pages?.get(page.key) !== page || !rowCurrent()) throw Error('原任务入口当前不可用');
      navigate(target);
    } catch (error) { if (!active.aborted && current()) { setOpenError(true);
      if (accessDenied(error)) { rejection.current++; setWithdrawn(true); } } throw error; }
    finally { if (opening.current === controller) opening.current = null; if (lifetime.current) setOpeningId(null); }
  };
  const empty = text(view === 'recent' ? recent.length ? '当前没有匹配且可读的最近任务' : '还没有打开过原任务'
    : view === 'attention' ? '当前没有需要跟进的任务' : '当前没有匹配的原任务',
    view === 'recent' ? recent.length ? 'No matching accessible recent tasks' : 'No original task has been opened yet'
      : view === 'attention' ? 'No task needs follow-up' : 'No matching original tasks');
  const busy = query.isFetching || openingId !== null;
  return <>
    {ownerOnly && <p className="agent-subtitle">{text('此来源仅覆盖本人发起的原任务。分配、参与和组织监督尚未接通。',
      'This source covers tasks you initiated. Assignment, participation and organization supervision are not connected.')}</p>}
    {recentError && view === 'recent' && <Alert type="warning" title={text('本机最近任务定位无法读取', 'Recent task locators could not be read')}
      description={text('请从我的任务读取原记录；没有使用缓存标题或重新执行任务。', 'Read original records from My tasks. Cached titles were not used and no task was executed.')} />}
    {openError && <Alert type="warning" title={text('原任务当前无法打开，请重新读取', 'The original task could not be opened. Reload it.')}
      action={<Button disabled={busy} onClick={() => { if (current()) void query.refetch(); }}>{text('重新读取', 'Reload')}</Button>} />}
    {!(recentError && view === 'recent') && <QueryState loading={query.isPending && (view !== 'recent' || recent.length > 0)} error={query.error} onRetry={query.refetch}>
      {!query.error && (summary ? <>
        {rows.length ? <ul className="agent-work-list">{rows.map(row => <li key={row.taskId}><div><span>{title(row)}</span>
          <p>{text(...labels[row.status])} · {new Date(row.updatedAt).toLocaleString(locale)}</p></div>
          <ActionButton variant="secondary" disabled={busy} label={text('查看任务', 'Open task')} onAction={() => open(row)} />
        </li>)}</ul> : <p className="agent-source-empty">{empty}</p>}
        <div className="agent-source-actions"><Button disabled={busy} onClick={() => navigate(`/agent?view=${view}`)}>{text('查看全部', 'View all')}</Button></div>
      </> : <>
        <Table rowKey="taskId" dataSource={rows} loading={query.isFetching} refreshing={query.isFetching} onRefresh={query.refetch}
          pagination={false} sorting={false} locale={{ emptyText: empty }} columns={[
            { key: 'task', title: text('任务', 'Task'), render: (_, row) => <DataTableText primary={title(row)} secondary={row.taskId} /> },
            { key: 'status', title: text('状态', 'Status'), render: (_, row) => <DataTableStatus tone={tones[row.status]}>{text(...labels[row.status])}</DataTableStatus> },
            { key: 'updated', title: text('更新时间', 'Updated'), render: (_, row) => new Date(row.updatedAt).toLocaleString(locale) },
            { key: 'action', title: text('操作', 'Action'), render: (_, row) => <ActionButton variant="secondary" disabled={busy}
              label={text('查看任务', 'Open task')} onAction={() => open(row)} /> },
          ]} />
        {view !== 'recent' && <div className="workbench-pager" aria-label={text('原任务分页', 'Original task pages')}>
          <Button disabled={busy || Boolean(query.error) || position.page === 0} onClick={() => setPosition(value => ({ ...value, page: value.page - 1 }))}>{text('上一页', 'Previous')}</Button>
          <span>{text(`第 ${position.page + 1} 页`, `Page ${position.page + 1}`)}</span>
          <Button disabled={busy || Boolean(query.error) || !query.data?.nextCursor} onClick={() => {
            if (!current() || !query.data?.nextCursor) return;
            const cursor = query.data.nextCursor;
            setPosition(value => ({ page: value.page + 1, cursors: [...value.cursors.slice(0, value.page + 1), cursor] }));
          }}>{text('下一页', 'Next')}</Button>
        </div>}
      </>)}
    </QueryState>}
    {view === 'attention' && <p className="agent-subtitle">{text('打开原任务核对补充、批准或异常；任务状态本身不代表批准资格。', 'Open the original task to verify input, approval or an issue. Status alone does not grant approval authority.')}</p>}
  </>;
}
