/** Local recent locators are reauthorized independently by each original
 * source, then merged in open order for the currently selected scope. */
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import type { Dayjs } from 'dayjs';
import { Link, useNavigate } from 'react-router-dom';
import { corePageKey, corePageText } from '@rental-os/core-contracts';
import { AI_TASK_STATUSES_DRAFT, bindAiTaskMetadataWindow, isAiTaskMetadataPage, type AiTaskMetadataPageDraft,
  type AiTaskMetadataQueryDraft, type AiTaskStatusDraft } from '@rental-os/platform-contracts';
import { usePlatformApplication } from '../../application-context';
import { useCoreSession } from '../../core/useCoreSession';
import { useLocale } from '../../app/locale';
import { isTransientRefreshError, useAdminRuntime, useAdminSession } from '../../runtime';
import { ActionButton, Alert, DataTableText, DatePicker, ListFilterBar, ListFilterItem, SearchField, Select, Table } from '../../components/ui';
import { AGENT_TASK_METADATA_READ_WINDOW_MS, InvalidAgentRecentTaskLocators, agentTaskConversationPresets,
  agentTaskSearchQuery, agentTaskSourceIsInitiatorOnly, canReadAgentTaskSource, readAgentRecentTasks, resolveAgentTaskDestination, type AgentRecentTaskLocator,
  type PlatformAgentTaskSource } from './agent-task-sources';
import type { AgentTaskSourceBinding } from './agent-task-collection-scope';
import { AGENT_RECENT_TASK_LIMIT, agentRecentTaskKey } from './agent-task-recent-locators';
import { useAgentCapabilityDirectory } from './useAgentCapabilities';
import { useAgentTaskReadExpiry } from './useAgentTaskReadExpiry';

type RecentRecord = { task: AiTaskMetadataPageDraft['items'][number]; openedAt: string; until: number };
type RecentPage = { records: RecentRecord[]; incomplete: boolean };
const recentReadParallelism = 4;
const recentPreviewCandidatesPerSource = 5, recentPreviewLimit = 3;

function mayIsolateRecentRead(error: unknown): boolean {
  const fault = error as { code?: unknown; message?: unknown; response?: { status?: number; data?: { code?: unknown } } } | null;
  const status = fault?.response?.status;
  if (status !== undefined && status !== 403 && status !== 404) return false;
  const code = fault?.response?.data?.code ?? fault?.code;
  return code === 'AI_ACCESS_DENIED' || code === 'AI_RESOURCE_UNAVAILABLE'
    || (code === undefined && fault?.message === 'AI_ACCESS_DENIED');
}

async function readRecentSource(source: PlatformAgentTaskSource, filter: AiTaskMetadataQueryDraft,
  saved: readonly AgentRecentTaskLocator[], signal: AbortSignal, current: () => boolean): Promise<RecentPage> {
  const check = () => { if (signal.aborted || !current()) throw Error('AI_SCOPE_CHANGED'); };
  const read = async (locators: readonly AgentRecentTaskLocator[]) => {
    check();
    const times = new Map(locators.map(item => [item.taskId, item.openedAt]));
    const command = { ...filter, limit: locators.length, taskIds: [...times.keys()] };
    const started = performance.now();
    let page: AiTaskMetadataPageDraft;
    try { page = await source.list(command, signal, current); }
    catch (error) {
      check();
      if (!mayIsolateRecentRead(error)) throw error;
      return { ok: false as const, error };
    }
    check();
    if (!isAiTaskMetadataPage(page, command) || page.nextCursor !== null) throw Error('AI_RESOURCE_UNAVAILABLE');
    const bound = bindAiTaskMetadataWindow(page, started, AGENT_TASK_METADATA_READ_WINDOW_MS);
    return { ok: true as const, records: bound.records.map(record => ({ ...record, openedAt: times.get(record.task.taskId)! })) };
  };

  if (!saved.length) return { records: [], incomplete: false };
  const batch = await read(saved);
  if (batch.ok) return { records: batch.records, incomplete: false };
  if (saved.length === 1) throw batch.error;

  // An original list can reject the whole batch when just one Task's policy
  // changed. Reuse the same filtered, authorized reader for the exact locators.
  const readable: AgentRecentTaskLocator[] = [];
  let incomplete = false;
  for (let offset = 0; offset < saved.length; offset += recentReadParallelism) {
    const group = saved.slice(offset, offset + recentReadParallelism);
    const results = await Promise.allSettled(group.map(locator => read([locator])));
    check();
    for (const [index, result] of results.entries()) {
      if (result.status === 'rejected') {
        // A short transport failure on an exact locator must not hide rows
        // that can still pass the final batch read. Identity and protocol
        // errors still invalidate the whole source.
        if (!isTransientRefreshError(result.reason)) throw result.reason;
        incomplete = true;
      } else if (!result.value.ok) incomplete = true;
      else if (result.value.records.length) readable.push(group[index]);
    }
  }
  if (!readable.length) {
    if (incomplete) throw batch.error;
    return { records: [], incomplete: false };
  }
  // Deliver the fresh combined read. Per locator results may have changed
  // while the other policies were being checked.
  const final = await read(readable);
  if (!final.ok) throw final.error;
  return { records: final.records, incomplete };
}

const statuses: { [K in AiTaskStatusDraft]: [string, string] } = {
  queued: ['已登记', 'Registered'], running: ['运行中', 'Running'], waiting_input: ['等待补充', 'Awaiting input'],
  waiting_confirmation: ['等待确认', 'Awaiting confirmation'], waiting_external: ['等待外部核对', 'Awaiting external result'],
  cancel_requested: ['取消已请求', 'Cancellation requested'], cancelled: ['已取消', 'Cancelled'], succeeded: ['已完成', 'Completed'],
  partially_succeeded: ['部分完成', 'Partly completed'], failed: ['失败', 'Failed'],
};

export function AgentTaskRecent({ readers, scopeKey, preview = false }: {
  readers: readonly AgentTaskSourceBinding[]; scopeKey: string; preview?: boolean;
}) {
  const options = usePlatformApplication(), cores = useCoreSession(), capabilities = useAgentCapabilityDirectory();
  const runtime = useAdminRuntime(), session = useAdminSession(), queryClient = useQueryClient(), navigate = useNavigate();
  const { locale } = useLocale(), text = (zh: string, en: string) => locale === 'en-US' ? en : zh;
  const epoch = runtime.currentSessionEpoch(), tenantId = session.tenant?.tenantId, subjectId = session.user?.id;
  const user = JSON.stringify(session.user), pages = options.pages!;
  const reader = useId();
  const lifetime = useRef(false), generation = useRef(0);
  const currentReaders = useRef<ReadonlySet<AgentTaskSourceBinding>>(new Set());
  const opening = useRef<{ controller: AbortController; key: string; binding: AgentTaskSourceBinding; current(): boolean } | null>(null);
  const sourceGeneration = useRef(new Map<string, number>());
  const [revision, setRevision] = useState(0), [openingId, setOpeningId] = useState<string | null>(null);
  const [, updateSource] = useState(0);
  const [draft, setDraft] = useState(''), [search, setSearch] = useState(''), [status, setStatus] = useState<AiTaskStatusDraft | 'all'>('all');
  const [period, setPeriod] = useState<[Dayjs, Dayjs] | null>(null), [rangeError, setRangeError] = useState(false);
  const stopOpening = (sourceKey?: string) => {
    const flight = opening.current;
    if (!flight || sourceKey !== undefined && flight.key !== sourceKey) return;
    // Release the slot now so a late response cannot keep other sources
    // disabled or clear a newer open action.
    opening.current = null;
    flight.controller.abort();
    if (lifetime.current) setOpeningId(null);
  };
  useLayoutEffect(() => {
    lifetime.current = true;
    // A visibility event ends captured reads even when hide/show are batched
    // and document.hidden is already false when their response arrives.
    const invalidate = () => { stopOpening(); setRevision(++generation.current); };
    document.addEventListener('visibilitychange', invalidate);
    return () => { lifetime.current = false; stopOpening();
      document.removeEventListener('visibilitychange', invalidate); };
  }, []);
  useLayoutEffect(() => {
    currentReaders.current = new Set(readers);
  }, [readers]);
  const renew = () => { stopOpening(); setRevision(++generation.current); };
  const renewSource = (key: string) => {
    stopOpening(key);
    sourceGeneration.current.set(key, (sourceGeneration.current.get(key) ?? 0) + 1);
    updateSource(value => value + 1);
  };
  const filter: AiTaskMetadataQueryDraft = { ...(search ? { query: search } : {}), ...(status === 'all' ? {} : { status }),
    ...(period ? { createdFrom: period[0].toISOString(), createdBefore: period[1].toISOString() } : {}) };
  const entries = readers.map(binding => {
    const { source, containerKey } = binding;
    const sourceFilter = agentTaskSearchQuery(source, filter);
    const key = corePageKey(source.coreId, source.id), pageKey = corePageKey(source.coreId, source.pageId), registered = pages.get(pageKey);
    const storageKey = agentRecentTaskKey(tenantId, subjectId, source, containerKey), sourceRevision = sourceGeneration.current.get(key) ?? 0;
    const current = () => {
      if (!lifetime.current || !currentReaders.current.has(binding) || document.hidden || rangeError || generation.current !== revision
        || (sourceGeneration.current.get(key) ?? 0) !== sourceRevision || runtime.currentSessionEpoch() !== epoch) return false;
      const live = runtime.getSession();
      return Boolean(live.sessionVerified && tenantId && subjectId && live.tenant?.tenantId === tenantId && live.user?.id === subjectId
        && !live.user.isSaasAdmin && !live.user.mustChangePassword && user === JSON.stringify(live.user)
        && registered && pages.get(pageKey) === registered && options.agentTaskSources?.includes(source)
        && binding.scopeCurrent()
        && canReadAgentTaskSource(source, pages, cores.canAccess, cores.canReadPage));
    };
    const core = cores.data?.cores.find(item => item.core.id === source.coreId)?.core.name ?? source.coreId;
    return { source, key, binding, containerKey, storageKey, current, sourceFilter, title: `${core} · ${corePageText(source.label, locale)}`,
      queryKey: ['agent-recent-read', reader, scopeKey, key, binding.generation, revision, sourceRevision, preview, sourceFilter] };
  });
  const storageKeysKey = JSON.stringify(entries.map(entry => [entry.storageKey, entry.key]));
  useEffect(() => {
    const keys = new Map<string, string>(JSON.parse(storageKeysKey));
    const changed = (event: StorageEvent) => {
      if (event.key === null) { renew(); return; }
      const key = keys.get(event.key);
      if (key !== undefined) renewSource(key);
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, [storageKeysKey]);
  const queries = useQueries({ queries: entries.map(entry => ({ queryKey: entry.queryKey, enabled: !rangeError,
    retry: false as const, gcTime: 0, networkMode: 'always' as const, refetchOnWindowFocus: 'always' as const,
    refetchOnReconnect: 'always' as const, meta: { liveRefresh: false },
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const active = AbortSignal.any([signal, runtime.currentSessionSignal()]);
      if (active.aborted || !entry.current()) throw Error('AI_SCOPE_CHANGED');
      const saved = readAgentRecentTasks(window.localStorage, entry.storageKey);
      const command: AiTaskMetadataQueryDraft = { ...entry.sourceFilter,
        ...(agentTaskSourceIsInitiatorOnly(entry.source) && subjectId ? { initiatorId: subjectId } : {}) };
      const candidates = preview ? saved.sort((left, right) => right.openedAt.localeCompare(left.openedAt)
        || left.taskId.localeCompare(right.taskId)).slice(0, recentPreviewCandidatesPerSource) : saved;
      return readRecentSource(entry.source, command, candidates, active, entry.current);
    } })) });
  useLayoutEffect(() => {
    // A refresh or a removed source can retire the exact observation used for
    // an open, even while the original task lookup is still in flight.
    if (opening.current && !opening.current.current()) stopOpening();
  });
  type Row = RecentRecord & { index: number; rowKey: string };
  const observed = queries.map((query, index) => !query.error && entries[index].current() ? query.data : undefined);
  const now = performance.now();
  const expired = observed.map(page => page?.records.some(record => !(record.until > now)) === true);
  const nextExpiry = Math.min(...observed.flatMap(page => (page?.records ?? []).filter(record => record.until > now).map(record => record.until)));
  useAgentTaskReadExpiry(nextExpiry, deadline => {
    const now = performance.now();
    entries.forEach((entry, index) => {
      const page = observed[index];
      if (!entry.current() || !page?.records.some(record => record.until >= deadline && record.until <= now)) return;
      const flight = opening.current;
      if (flight?.binding === entry.binding && !flight.current()) stopOpening(entry.key);
      const cached = queryClient.getQueryState<RecentPage>(entry.queryKey);
      if (!preview && navigator.onLine && opening.current?.key !== entry.key
        && cached?.status === 'success' && cached.data === page && cached.fetchStatus === 'idle')
        void queries[index].refetch({ cancelRefetch: false });
    });
  });
  const ordered = observed.flatMap((page, index) => (page?.records ?? []).filter(row => row.until > now).map(row => ({ ...row, index,
    rowKey: JSON.stringify([entries[index].source.coreId, entries[index].containerKey, row.task.taskId]) })));
  ordered.sort((left, right) => Date.parse(right.openedAt) - Date.parse(left.openedAt) || left.rowKey.localeCompare(right.rowKey));
  const unique = new Set<string>();
  const rows = ordered.filter(row => {
    if (unique.has(row.rowKey)) return false;
    unique.add(row.rowKey);
    return true;
  }).slice(0, preview ? recentPreviewLimit : AGENT_RECENT_TASK_LIMIT);
  const open = async (row: Row) => {
    const entry = entries[row.index], controller = new AbortController(), signal = AbortSignal.any([controller.signal, runtime.currentSessionSignal()]);
    const page = observed[row.index];
    const live = () => {
      const cached = queryClient.getQueryState<RecentPage>(entry.queryKey);
      return Boolean(!signal.aborted && entry.current() && cached?.status === 'success' && cached.fetchStatus === 'idle' && !cached.error
        && page && cached.data === page && row.until > performance.now());
    };
    if (opening.current || !live()) throw Error('AI_SCOPE_CHANGED');
    opening.current = { controller, key: entry.key, binding: entry.binding, current: live };
    setOpeningId(row.rowKey);
    try {
      const destination = await resolveAgentTaskDestination(entry.source, row.task, { pages, presets: agentTaskConversationPresets(options, capabilities.data),
        isCapabilityCurrent: capabilities.isCurrent, canReadPage: cores.canReadPage, subjectId, signal, current: live });
      if (!live()) throw Error('AI_SCOPE_CHANGED');
      navigate(destination());
    } catch (error) {
      // Retire only the source used for this open. An earlier refresh may
      // have made the row inoperable without replacing the captured scope.
      if (!signal.aborted && entry.current() && opening.current?.controller === controller) renewSource(entry.key);
      throw error;
    } finally {
      if (opening.current?.controller === controller) {
        opening.current = null;
        if (lifetime.current) setOpeningId(null);
      }
    }
  };
  const refreshing = queries.some(query => query.isFetching);
  const incomplete = queries.some((query, index) => query.error || observed[index]?.incomplete || expired[index]);
  const title = (row: Row) => {
    const label = entries[row.index].source.sceneLabels?.[row.task.sceneCode];
    return label ? corePageText(label, locale) : row.task.sceneCode;
  };
  const sourceWarnings = queries.map((query, index) => {
    const entry = entries[index];
    if (query.error instanceof InvalidAgentRecentTaskLocators) return <Alert key={entry.key} type="warning"
      title={`${entry.title} · ${text('最近记录无法读取', 'Recent records could not be read')}`}
      description={text('从原任务页打开一条当前可读的任务，即可重新记录。', 'Open a task you can currently read to start a new recent record.')} />;
    return (query.error || observed[index]?.incomplete || expired[index]) && <Alert key={entry.key} type="warning"
      title={`${entry.title} · ${query.error ? text('最近任务暂无法读取', 'Could not read recent tasks')
        : text('部分最近任务当前无法核对', 'Some recent tasks could not be verified')}`}
      action={<ActionButton variant="secondary" label={text('重试', 'Retry')} onAction={async () => {
        if (entry.current()) await query.refetch({ throwOnError: true });
      }} />} />;
  });
  const openTask = (row: Row) => <ActionButton variant="secondary" disabled={openingId !== null || queries[row.index].isFetching}
    label={text('打开原任务', 'Open original task')} onAction={() => open(row)} />;
  if (preview) return <section aria-label={text('最近打开', 'Recently opened')}>
    <div className="agent-section-heading"><h4>{text('最近打开', 'Recently opened')}</h4>
      <Link to="/agent?view=recent">{text('查看最近任务', 'View recent tasks')}</Link></div>
    {sourceWarnings}
    {rows.length ? <ul className="agent-work-list" aria-busy={refreshing}>{rows.map(row => <li key={row.rowKey}>
      <div><span>{title(row)}</span><p>{entries[row.index].title} · {text(...statuses[row.task.status])} · {new Date(row.openedAt).toLocaleString(locale)}</p></div>
      {openTask(row)}
    </li>)}</ul> : refreshing ? <p role="status" className="agent-source-empty">{text('正在核对最近任务', 'Checking recent tasks')}</p>
      : !incomplete && <p className="agent-source-empty">{text('本次未核到可读的最近任务', 'No readable recent tasks were verified in this preview')}</p>}
  </section>;
  return <>
    <ListFilterBar>
      <ListFilterItem label={text('任务搜索', 'Search tasks')} width="search" active={Boolean(search)}>
        <SearchField label={text('搜索任务编号或场景', 'Search task ID or scene')} placeholder={text('任务编号或场景', 'Task ID or scene')}
          value={draft} onValueChange={value => setDraft(value.slice(0, 160))} onSearch={value => { setSearch(value.trim().slice(0, 160)); renew(); }}
          onClear={() => { setDraft(''); setSearch(''); renew(); }} />
      </ListFilterItem>
      <ListFilterItem label={text('创建时间', 'Created')} width="dateRange" active={period !== null}>
        <DatePicker.RangePicker showTime allowClear value={period} placeholder={[text('开始时间（含）', 'From (inclusive)'), text('结束时间（不含）', 'Before (exclusive)')]}
          onChange={value => {
            const valid = !!value?.[0]?.isValid() && !!value[1]?.isValid() && value[1].valueOf() > value[0].valueOf();
            setPeriod(valid && value ? [value[0]!, value[1]!] : null);
            setRangeError(!!value && !valid); renew();
          }} />
      </ListFilterItem>
      <ListFilterItem label={text('任务状态', 'Task status')} active={status !== 'all'}>
        <Select aria-label={text('任务状态', 'Task status')} value={status} onChange={value => { setStatus(value as typeof status); renew(); }}
          options={[{ value: 'all', label: text('全部状态', 'All statuses') },
            ...AI_TASK_STATUSES_DRAFT.map(value => ({ value, label: text(...statuses[value]) }))]} />
      </ListFilterItem>
    </ListFilterBar>
    {rangeError ? <Alert type="warning" title={text('请选择完整时间范围，结束时间须晚于开始时间', 'Choose a complete range with the end after the start')} /> : <>
      {sourceWarnings}
      <Table<Row> rowKey="rowKey" pagination={false} sorting={false} dataSource={rows} loading={refreshing && !rows.length}
        refreshing={refreshing} onRefresh={() => Promise.all(queries.map((query, index) => entries[index].current() && query.refetch()))} columns={[
          { key: 'task', title: text('原任务', 'Original task'), render: (_, row) => <DataTableText primary={title(row)} secondary={row.task.taskId} /> },
          { key: 'source', title: text('来源', 'Source'), render: (_, row) => entries[row.index].title },
          { key: 'status', title: text('状态', 'Status'), render: (_, row) => text(...statuses[row.task.status]) },
          { key: 'opened', title: text('最后打开', 'Last opened'), render: (_, row) => new Date(row.openedAt).toLocaleString(locale) },
          { key: 'open', title: text('操作', 'Action'), render: (_, row) => openTask(row) },
        ]} locale={{ emptyText: incomplete ? text('本次暂无可显示的最近任务', 'There are no recent tasks to show from this check')
        : text('当前没有匹配且可读的最近任务', 'No matching accessible recent tasks') }} />
    </>}
  </>;
}
