/** Original task collections with independent source failures and cursors.
 * No writes/approval inference: opening resolves the original turn or GUI.
 * Only bounded recent locators persist; every title and status is reread. */
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Dayjs } from 'dayjs';
import { useNavigate } from 'react-router-dom';
import { corePageKey, corePageText } from '@rental-os/core-contracts';
import { AI_TASK_STATUSES_DRAFT, bindAiTaskMetadataWindow, isAiTaskMetadataPage, projectAiTaskMetadataWindow,
  type AiTaskMetadataPageDraft, type AiTaskMetadataQueryDraft, type AiTaskMetadataWindow, type AiTaskStatusDraft } from '@rental-os/platform-contracts';
import { usePlatformApplication } from '../../application-context';
import { useAdminRuntime, useAdminSession } from '../../runtime';
import { useCoreSession } from '../../core/useCoreSession';
import { useLocale } from '../../app/locale';
import { ActionButton, Alert, Button, DataTableStatus, DataTableText, DatePicker, Empty, ListFilterBar, ListFilterItem, ListSection, SearchField, Select, Table } from '../../components/ui';
import { QueryState } from '../../components/QueryState';
import { useAgentCapabilityDirectory } from './useAgentCapabilities';
import { AGENT_TASK_METADATA_READ_WINDOW_MS, agentTaskConversationPresets, agentTaskSearchQuery, agentTaskSourceIsInitiatorOnly,
  canReadAgentTaskSource, isAgentTaskAccessDenied, resolveAgentTaskDestination, type PlatformAgentTaskSource } from './agent-task-sources';
import type { AgentTaskSourceBinding } from './agent-task-collection-scope';
import { useAgentTaskReadExpiry } from './useAgentTaskReadExpiry';

type TaskRow = AiTaskMetadataPageDraft['items'][number];
type TaskPageRead = { window: AiTaskMetadataWindow; generation: number };
type PageCursor = { cursor?: string; until: number };
const firstPage: PageCursor = { until: Infinity };
const progressStatuses = ['queued', 'running', 'waiting_input', 'waiting_confirmation', 'waiting_external', 'cancel_requested'] as const satisfies readonly AiTaskStatusDraft[];
const labels: Record<AiTaskStatusDraft, [string, string]> = {
  queued: ['已登记', 'Registered'], running: ['运行中', 'Running'], waiting_input: ['等待补充', 'Awaiting input'],
  waiting_confirmation: ['等待确认', 'Awaiting confirmation'], waiting_external: ['等待外部核对', 'Awaiting external result'],
  cancel_requested: ['取消已请求', 'Cancellation requested'], cancelled: ['已取消', 'Cancelled'], succeeded: ['已完成', 'Completed'],
  partially_succeeded: ['部分完成', 'Partly completed'], failed: ['失败', 'Failed'],
};
const tones = { queued: 'neutral', running: 'active', waiting_input: 'warning', waiting_confirmation: 'warning',
  waiting_external: 'info', cancel_requested: 'info', cancelled: 'neutral', succeeded: 'success', partially_succeeded: 'warning', failed: 'error' } as const;

export function AgentTasks({ readers, scopeKey, summary = false }: { readers: readonly AgentTaskSourceBinding[]; scopeKey: string; summary?: boolean }) {
  const { locale } = useLocale();
  const text = (zh: string, en: string) => locale === 'en-US' ? en : zh;
  const [draft, setDraft] = useState(''), [query, setQuery] = useState(''), [status, setStatus] = useState<AiTaskStatusDraft | 'all'>('all');
  const [period, setPeriod] = useState<[Dayjs, Dayjs] | null>(null), [rangeError, setRangeError] = useState(false);
  const filterVersion = useRef(0), [revision, setRevision] = useState(0);
  const revise = () => setRevision(++filterVersion.current);
  const search = (value: string) => { if (value !== query) { revise(); setQuery(value); } };
  const filter: AiTaskMetadataQueryDraft = summary ? { statuses: progressStatuses } : { ...(query ? { query } : {}),
    ...(status !== 'all' ? { status } : {}),
    ...(period ? { createdFrom: period[0].toISOString(), createdBefore: period[1].toISOString() } : {}) };
  return <>
    {!summary && <ListFilterBar>
      <ListFilterItem label={text('任务搜索', 'Search tasks')} width="search" active={Boolean(query)}>
        <SearchField label={text('搜索任务编号或场景', 'Search task ID or scene')} placeholder={text('任务编号或场景', 'Task ID or scene')}
          value={draft} onValueChange={value => setDraft(value.slice(0, 160))} onSearch={value => search(value.trim().slice(0, 160))}
          onClear={() => { setDraft(''); search(''); }} />
      </ListFilterItem>
      <ListFilterItem label={text('创建时间', 'Created')} width="dateRange" active={period !== null}>
        <DatePicker.RangePicker showTime allowClear value={period} placeholder={[text('开始时间（含）', 'From (inclusive)'), text('结束时间（不含）', 'Before (exclusive)')]}
          onChange={value => {
            revise();
            if (!value) { setPeriod(null); setRangeError(false); return; }
            if (!value[0]?.isValid() || !value[1]?.isValid() || value[1].valueOf() <= value[0].valueOf()) { setPeriod(null); setRangeError(true); return; }
            setPeriod([value[0], value[1]]); setRangeError(false);
          }} />
      </ListFilterItem>
      <ListFilterItem label={text('任务状态', 'Task status')} active={status !== 'all'}>
        <Select aria-label={text('任务状态', 'Task status')} value={status} onChange={value => {
          if (value !== status) { revise(); setStatus(value as typeof status); }
        }}
          options={[{ value: 'all', label: text('全部状态', 'All statuses') },
            ...AI_TASK_STATUSES_DRAFT.map(value => ({ value, label: text(...labels[value]) }))]} />
      </ListFilterItem>
    </ListFilterBar>}
    {rangeError ? <Alert type="warning" title={text('请选择完整时间范围，结束时间须晚于开始时间', 'Choose a complete range with the end after the start')} />
      : readers.length ? readers.map(reader => <TaskSource key={`${reader.generation}:${revision}`}
      source={reader.source} bindingGeneration={reader.generation} scopeKey={scopeKey} scopeCurrent={reader.scopeCurrent}
      summary={summary} filter={filter} filterCurrent={() => filterVersion.current === revision} />)
      : <Empty description={text('当前范围尚未接入原 Agent 任务来源', 'Original Agent tasks are not connected in this scope')} />}
  </>;
}

function TaskSource({ source, ...props }: TaskReadProps) {
  const cores = useCoreSession(), { locale } = useLocale();
  const sourceTitle = `${cores.data?.cores.find(entry => entry.core.id === source.coreId)?.core.name ?? source.coreId} · ${corePageText(source.label, locale)}`;
  // Original read ports reauthorize history in its own scope. New-business
  // readiness is not a history permission and must not block these reads.
  return <ListSection title={sourceTitle}><TaskResults source={source} {...props} /></ListSection>;
}

type TaskReadProps = {
  source: PlatformAgentTaskSource; bindingGeneration: number; scopeKey: string; summary: boolean; filter: AiTaskMetadataQueryDraft;
  filterCurrent(): boolean; scopeCurrent(): boolean;
};

function TaskResults({ source, bindingGeneration, scopeKey, summary, filter, filterCurrent, scopeCurrent }: TaskReadProps) {
  const options = usePlatformApplication(), runtime = useAdminRuntime(), session = useAdminSession(), cores = useCoreSession();
  const client = useQueryClient();
  const capabilities = useAgentCapabilityDirectory(), navigate = useNavigate(), { locale } = useLocale();
  const text = (zh: string, en: string) => locale === 'en-US' ? en : zh;
  const epoch = runtime.currentSessionEpoch(), page = options.pages!.get(corePageKey(source.coreId, source.pageId))!;
  const identity = JSON.stringify([session.tenant?.tenantId, session.user]);
  const lifetime = useRef(false), opening = useRef<{ controller: AbortController; until: number } | null>(null);
  const rejection = useRef(0), visibilityRevision = useRef(0);
  const [visible, setVisible] = useState({ shown: !document.hidden, revision: 0 });
  const [openingId, setOpeningId] = useState<string | null>(null), [openError, setOpenError] = useState(false);
  const cancelOpening = () => {
    const flight = opening.current;
    if (!flight) return;
    opening.current = null;
    flight.controller.abort();
    if (lifetime.current) setOpeningId(null);
  };
  useLayoutEffect(() => {
    lifetime.current = true;
    const change = () => { cancelOpening(); setVisible({ shown: !document.hidden, revision: ++visibilityRevision.current }); };
    document.addEventListener('visibilitychange', change);
    return () => { lifetime.current = false; cancelOpening(); document.removeEventListener('visibilitychange', change); };
  }, []);
  const current = () => {
    const now = runtime.getSession();
    return lifetime.current && !document.hidden && visible.revision === visibilityRevision.current && filterCurrent()
      && epoch === runtime.currentSessionEpoch() && now.sessionVerified && !!now.user?.id && !now.user.isSaasAdmin && !now.user.mustChangePassword
      && now.user?.id === session.user?.id && now.tenant?.tenantId === session.tenant?.tenantId
      && identity === JSON.stringify([now.tenant?.tenantId, now.user])
      && options.pages?.get(page.key) === page
      && options.agentTaskSources?.includes(source) === true
      && canReadAgentTaskSource(source, options.pages!, cores.canAccess, cores.canReadPage)
      && scopeCurrent();
  };
  const [position, setPosition] = useState({ cursors: [firstPage], revision: 0 });
  const requestedPosition = useRef(position);
  const pageCurrent = () => current() && requestedPosition.current === position;
  const pageNumber = position.cursors.length, anchor = position.cursors.at(-1)!, previous = position.cursors.at(-2);
  const anchorCurrent = () => anchor.until > performance.now();
  const anchorExpired = !anchorCurrent(), previousExpired = !!previous && previous.until <= performance.now();
  const [requiredGeneration, setRequiredGeneration] = useState(0);
  const limit = summary ? 5 : 20;
  const ownerOnly = agentTaskSourceIsInitiatorOnly(source);
  const command = agentTaskSearchQuery(source, { ...filter, limit, ...(ownerOnly && session.user?.id ? { initiatorId: session.user.id } : {}),
    ...(anchor.cursor ? { cursor: anchor.cursor } : {}) });
  // A newly mounted reader must not inherit a just-closed tab's query cache.
  const reader = useId();
  const queryKey = ['agent-original-tasks', reader, scopeKey, source.coreId, source.id, bindingGeneration,
    command, visible.revision, position.revision];
  const query = useQuery<TaskPageRead>({ queryKey,
    enabled: visible.shown && !anchorExpired, retry: false, gcTime: 0, staleTime: 0, networkMode: 'always',
    refetchOnWindowFocus: 'always', refetchOnReconnect: 'always', refetchInterval: false, meta: { liveRefresh: false },
    queryFn: async ({ signal }) => {
      const active = AbortSignal.any([signal, runtime.currentSessionSignal()]);
      const generation = rejection.current;
      const live = () => !active.aborted && pageCurrent() && generation === rejection.current;
      if (!live()) throw new DOMException('原任务读取已失效', 'AbortError');
      if (!anchorCurrent()) throw Error('AI_REVISION_CONFLICT');
      const started = performance.now();
      const result = await source.list(command, active, live);
      if (!live()) throw new DOMException('旧任务结果不能进入当前范围', 'AbortError');
      if (!anchorCurrent()) throw Error('AI_REVISION_CONFLICT');
      if (!isAiTaskMetadataPage(result, command) || result.nextCursor && position.cursors.some(value => value.cursor === result.nextCursor))
        throw Error('原任务摘要无法核实');
      return { window: bindAiTaskMetadataWindow(result, started, AGENT_TASK_METADATA_READ_WINDOW_MS), generation };
    } });
  const readyWindow = () => {
    const cached = client.getQueryState<TaskPageRead>(queryKey);
    return pageCurrent() && cached?.status === 'success' && cached.fetchStatus === 'idle' && !cached.error
      && cached.data?.generation === rejection.current ? cached.data.window : undefined;
  };
  const movePage = (cursors: PageCursor[]) => {
    const target = cursors.at(-1);
    if (!pageCurrent() || opening.current || !target || !(target.until > performance.now())) return;
    // Retire this page before React commits. Late reads cannot restore rows or
    // close a revocation warning after the user has chosen another page.
    const next = { cursors, revision: position.revision + 1 };
    requestedPosition.current = next;
    setPosition(next);
    setOpenError(false);
  };
  const withdrawn = requiredGeneration > 0 && query.data?.generation !== requiredGeneration;
  const observed = pageCurrent() && !withdrawn && !query.error ? query.data : undefined;
  const view = observed ? projectAiTaskMetadataWindow(observed.window, performance.now()) : undefined;
  const rows = view?.items ?? [];
  useAgentTaskReadExpiry(Math.min(view?.nextExpiry ?? Infinity, anchorExpired ? Infinity : anchor.until,
    previousExpired ? Infinity : previous?.until ?? Infinity), deadline => {
    const cached = client.getQueryState<TaskPageRead>(queryKey);
    if (!pageCurrent()) return;
    if (!anchorCurrent() && cached?.fetchStatus === 'fetching') void client.cancelQueries({ queryKey, exact: true });
    if (cached?.status !== 'success' || cached.data !== observed || observed?.generation !== rejection.current) return;
    if (opening.current && !(opening.current.until > performance.now())) cancelOpening();
    if (view?.nextExpiry === deadline && anchorCurrent() && !opening.current && cached.fetchStatus === 'idle' && navigator.onLine)
      void query.refetch({ cancelRefetch: false });
  });
  const title = (row: TaskRow) => source.sceneLabels?.[row.sceneCode] ? corePageText(source.sceneLabels[row.sceneCode], locale) : row.sceneCode;
  const open = async (row: TaskRow) => {
    const stamp = JSON.stringify(row);
    const findRow = () => readyWindow()?.records.find(item => item.task.taskId === row.taskId
      && item.until > performance.now() && JSON.stringify(item.task) === stamp);
    const observed = findRow();
    if (opening.current || !observed)
      throw new DOMException('原任务入口已失效，请重新读取', 'AbortError');
    const generation = rejection.current;
    const controller = new AbortController(); opening.current = { controller, until: observed.until }; setOpeningId(row.taskId); setOpenError(false);
    const active = AbortSignal.any([controller.signal, runtime.currentSessionSignal()]);
    const rowCurrent = () => !active.aborted && observed.until > performance.now() && !!findRow();
    try {
      const destination = await resolveAgentTaskDestination(source, row, { pages: options.pages!, presets: agentTaskConversationPresets(options, capabilities.data),
        isCapabilityCurrent: capabilities.isCurrent, canReadPage: cores.canReadPage, subjectId: session.user?.id,
        signal: active, current: rowCurrent });
      // Current registration owns the fallback; a model/source cannot supply a URL.
      if (options.pages?.get(page.key) !== page || !rowCurrent()) throw Error('原任务入口当前不可用');
      navigate(destination());
    } catch (error) {
      if (!active.aborted && pageCurrent() && generation === rejection.current) {
        setOpenError(true);
        // A background refresh can make the row temporarily inoperable, but
        // its earlier request still must not restore a just-denied source.
        if (isAgentTaskAccessDenied(error)) {
          setRequiredGeneration(++rejection.current);
          void client.cancelQueries({ queryKey, exact: true });
        }
      }
      throw error;
    }
    finally { if (opening.current?.controller === controller) { opening.current = null; if (lifetime.current) setOpeningId(null); } }
  };
  const empty = anchorExpired || view?.needsRecheck ? text('待重新核对原任务', 'Original tasks need to be checked again')
    : summary ? text('当前没有正在推进的任务', 'No tasks in progress') : text('当前没有匹配的原任务', 'No matching original tasks');
  const busy = query.isFetching || openingId !== null;
  const retry = async () => {
    if (!pageCurrent() || opening.current) return;
    const failure = query.error as { code?: string; message?: string; response?: { data?: { code?: string } } } | null;
    const code = failure?.response?.data?.code ?? failure?.code ?? failure?.message;
    // A rejected continuation cannot be renewed by resending it. Keep the
    // current filters and retire only this source's page; transport failures
    // still retry the same cursor while its observed deadline remains valid.
    if (!anchorCurrent() || anchor.cursor && (code === 'AI_INVALID_INPUT' || code === 'AI_REVISION_CONFLICT')) {
      movePage([firstPage]); return;
    }
    const result = await query.refetch();
    if (pageCurrent() && !result.isError && readyWindow()) setOpenError(false);
    return result;
  };
  return <>
    {ownerOnly && <p className="agent-subtitle">{text('此来源显示本人发起的原任务。', 'This source shows tasks you initiated.')}</p>}
    {openError && <Alert type="warning" title={text('原任务当前无法打开，请重新读取', 'The original task could not be opened. Reload it.')}
      action={<Button disabled={busy} onClick={retry}>{text('重新读取', 'Reload')}</Button>} />}
    {view?.needsRecheck && !openError && <Alert type="warning"
      title={text('部分原任务或续页需重新核对', 'Some original tasks or the next page need to be checked again')}
      action={<Button disabled={busy} onClick={retry}>{text('重新读取', 'Reload')}</Button>} />}
    {(anchorExpired || previousExpired) && <Alert type="warning"
      title={text('原任务分页已到期，请从第一页重新读取', 'This task page link has expired. Start again from the first page.')} />}
    {(query.error || anchorExpired || previousExpired) && pageNumber > 1 && <Button disabled={openingId !== null} onClick={() => movePage([firstPage])}>
      {text('返回第一页', 'Back to first page')}</Button>}
    <QueryState loading={query.isPending && !anchorExpired} error={query.error} onRetry={retry}>
      {!query.error && !withdrawn && (summary ? <>
        {rows.length ? <ul className="agent-work-list">{rows.map(row => <li key={row.taskId}><div><span>{title(row)}</span>
          <p>{text(...labels[row.status])} · {new Date(row.updatedAt).toLocaleString(locale)}</p></div>
          <ActionButton variant="secondary" disabled={busy} label={text('查看任务', 'Open task')} onAction={() => open(row)} />
        </li>)}</ul> : <p className="agent-source-empty">{empty}</p>}
      </> : <>
        <Table rowKey="taskId" dataSource={rows} loading={query.isFetching} refreshing={query.isFetching} onRefresh={retry}
          pagination={false} sorting={false} locale={{ emptyText: empty }} columns={[
            { key: 'task', title: text('任务', 'Task'), render: (_, row) => <DataTableText primary={title(row)} secondary={row.taskId} /> },
            { key: 'status', title: text('状态', 'Status'), render: (_, row) => <DataTableStatus tone={tones[row.status]}>{text(...labels[row.status])}</DataTableStatus> },
            { key: 'updated', title: text('更新时间', 'Updated'), render: (_, row) => new Date(row.updatedAt).toLocaleString(locale) },
            { key: 'action', title: text('操作', 'Action'), render: (_, row) => <ActionButton variant="secondary" disabled={busy}
              label={text('查看任务', 'Open task')} onAction={() => open(row)} /> },
          ]} />
        <div className="workbench-pager" aria-label={text('原任务分页', 'Original task pages')}>
          <Button disabled={busy || !previous || previousExpired} onClick={() => { if (previous && readyWindow()) movePage(position.cursors.slice(0, -1)); }}>
            {text('上一页', 'Previous')}</Button>
          <span>{text(`第 ${pageNumber} 页`, `Page ${pageNumber}`)}</span>
          <Button disabled={busy || anchorExpired || !view?.nextCursor} onClick={() => {
            const next = readyWindow()?.next;
            if (anchorCurrent() && next && !position.cursors.some(value => value.cursor === next.cursor)) movePage([...position.cursors, next]);
          }}>{text('下一页', 'Next')}</Button>
        </div>
      </>)}
    </QueryState>
  </>;
}
