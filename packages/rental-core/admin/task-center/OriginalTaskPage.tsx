/** 原任务的独立只读接点。只调用原列表、快照、事件、结果、收据及用量读口；不挂载
 * 混合任务中心、显示回报器或审批/继续/恢复控件，不以新建配置代替历史读权限。 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { bindAiTaskMetadataWindow, isAiTaskMetadataPage, projectAiTaskMetadataWindow,
  type AiTaskMetadataQueryDraft, type AiTaskMetadataWindow } from '@rental-os/platform-contracts';
import { AI_TASK_OBSERVATION_DRAFT_SCHEMAS,
  type AiTaskBusinessLocatorPageDraft, type AiTaskBusinessObservationDraft, type AiTaskEventPageDraft,
  type AiTaskEventResetDraft } from '@rental-os/shared';
import { validateAiLeafSchemaValue } from '@rental-os/platform-contracts/ai-gateway';
import { CorePage, ORIGINAL_TASK_DETAIL_READ_WINDOW_MS, ORIGINAL_TASK_METADATA_READ_WINDOW_MS, useCorePageHost, useOriginalTaskReadExpiry,
  useOriginalTaskReadRecorder } from '@rental-os/platform-admin/core';
import { isTransientRefreshError } from '@rental-os/platform-admin/runtime';
import { ActionButton, Alert, Button, Select } from '@rental-os/platform-admin/ui';
import { AiTaskWorkbench, type AiTaskDetailReader, type AiTaskWorkbenchProps } from '@rental-os/rental-legacy-ai-admin/source/ai-native/AiTaskWorkbench';
import { readTaskCenterDetail, validateTaskCenterSnapshot,
  type TaskCenterReadIssue } from '@rental-os/rental-legacy-ai-admin/source/ai-native/task-center-reader';
import { useAiManagementLocale } from '@rental-os/rental-legacy-ai-admin/source/ai-native/management-locale';
import { safeDisplayText } from '@rental-os/rental-legacy-ai-admin/source/ai-native/safe-display';
import { useRentalAssistantContext } from '../assistant/host';
import { conversationReadAccessDenied } from '../assistant/ai-native/conversation-read-errors';
import { originalBusinessObservation, TaskActionResults, taskHumanStepKey, taskHumanStepQuery,
  type TaskHumanStep } from '../assistant/ai-native/TaskHumanApproval';
import { OriginalTaskOrderLink } from './OriginalTaskOrderLink';
import { validateTaskUsageSummary } from './TaskUsageObservation';

const displayStatus = (status: string) => status === 'queued' ? 'registered' : status.startsWith('waiting_') ? 'waiting' : status;
type TaskCenterApi = ReturnType<typeof useRentalAssistantContext>['aiTaskCenterApi'];
type OriginalTaskSelection = { taskId: string | null; generation: number; abort: AbortController; until: number };
type OriginalTaskListRead = { window: AiTaskMetadataWindow; until: number };
type HistoryCursor = { cursor?: string; until: number };
const firstHistoryPage: HistoryCursor = { until: Infinity };
type OriginalOrderLink = { selection: OriginalTaskSelection; sceneVersion: string };
const createTaskSelection = (taskId: string | null, generation: number): OriginalTaskSelection => ({ taskId, generation,
  until: taskId ? performance.now() + ORIGINAL_TASK_DETAIL_READ_WINDOW_MS : Infinity, abort: new AbortController() });

function originalSourceFailure(source: 'snapshot' | 'events' | 'result', error: unknown): TaskCenterReadIssue | undefined {
  const failure = error as { name?: unknown; code?: unknown; message?: unknown; response?: { status?: number; data?: { code?: unknown } } } | null;
  const status = failure?.response?.status, codes = [failure?.code, failure?.message, failure?.response?.data?.code];
  if (status === 401 || failure?.name === 'AbortError' || codes.includes('ERR_CANCELED') || codes.includes('AI_SCOPE_CHANGED')) return;
  if (status === 403 || codes.includes('AI_ACCESS_DENIED')) return 'not_granted';
  if (source === 'result' && codes.includes('AI_RESULT_UNKNOWN')) return 'unknown';
  if (isTransientRefreshError(error) || codes.includes('AI_STORAGE_UNAVAILABLE') || codes.includes('AI_RESOURCE_UNAVAILABLE')) return 'unavailable';
}

class OriginalSnapshotIssue extends Error {
  constructor(readonly issue: TaskCenterReadIssue) { super('AI_ORIGINAL_SNAPSHOT_UNAVAILABLE'); }
}

async function readOriginalTaskDetail(api: TaskCenterApi, taskId: string, subjectId: string, signal: AbortSignal, current: () => boolean,
  selectedResultId?: string) {
  const check = () => { if (signal.aborted || !current()) throw Error('AI_SCOPE_CHANGED'); };
  const readMetadata = async () => {
    const query: AiTaskMetadataQueryDraft = { limit: 1, initiatorId: subjectId, taskIds: [taskId] };
    check();
    const started = performance.now(), page = await api.list(query, signal);
    check();
    if (!isAiTaskMetadataPage(page, query) || page.nextCursor !== null) throw Error('AI_RESOURCE_UNAVAILABLE');
    const [row] = bindAiTaskMetadataWindow(page, started, ORIGINAL_TASK_DETAIL_READ_WINDOW_MS).records;
    if (!row) throw Error('AI_ACCESS_DENIED');
    return row;
  };
  let detail: Awaited<ReturnType<typeof readTaskCenterDetail>>;
  try {
    detail = await readTaskCenterDetail({ ...api, async snapshot(id, active) {
      try { return await api.snapshot(id, active); }
      catch (error) {
        const issue = originalSourceFailure('snapshot', error);
        if (!issue) throw error;
        throw new OriginalSnapshotIssue(issue);
      }
    } }, taskId, signal, current, originalSourceFailure, selectedResultId);
  } catch (error) {
    if (!(error instanceof OriginalSnapshotIssue)) throw error;
    // The snapshot requires original events and terminal-step access as well.
    // Reauthorize exactly this Task through the independent original metadata read.
    const row = await readMetadata();
    return { kind: 'summary' as const, task: row.task, metadataUntil: row.until, issue: error.issue };
  }
  const { task, until: metadataUntil } = await readMetadata(), { snapshot } = detail;
  if (task.taskId !== snapshot.taskId || task.revision !== snapshot.revision || task.status !== snapshot.status
    || task.sceneCode !== snapshot.sceneCode || task.sceneVersion !== snapshot.sceneVersion || task.createdAt !== snapshot.createdAt
    || task.updatedAt !== snapshot.updatedAt || task.cancelRequestedAt !== snapshot.cancelRequestedAt) throw Error('AI_REVISION_CONFLICT');
  return { kind: 'detail' as const, ...detail, metadataUntil };
}

export function OriginalTaskPage() {
  const { session } = useRentalAssistantContext(), auth = session.useAuthStore(), host = useCorePageHost();
  const [search] = useSearchParams(), requested = search.getAll('taskId'), { t } = useAiManagementLocale();
  const taskId = requested.length === 1 && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,190}$(?![\s\S])/u.test(requested[0]) ? requested[0] : undefined;
  const [visibility, setVisibility] = useState({ visible: !document.hidden, revision: 0 });
  useEffect(() => { const change = () => setVisibility(value => ({ visible: !document.hidden, revision: value.revision + 1 }));
    document.addEventListener('visibilitychange', change); return () => document.removeEventListener('visibilitychange', change); }, []);
  const identity = JSON.stringify([session.currentSessionEpoch(), auth.tenant?.tenantId, auth.currentWorkspaceId, auth.user, host.lifetimeKey]);
  const permitted = auth.sessionVerified && !!auth.token && !!auth.user && !auth.user.isSaasAdmin && !auth.user.mustChangePassword
    && !!auth.tenant?.tenantId && !!auth.currentWorkspaceId
    && host.canAccess(host.page.coreId, host.page.definition.permissions);
  return <CorePage description={t('只读取原任务、结果与收据。')}>
    {requested.length > 0 && !taskId ? <Alert type="warning" title={t('原任务定位无效，未读取或执行任务。')} />
      : permitted && visibility.visible ? <OriginalTaskReader key={JSON.stringify([identity, taskId, visibility.revision])}
        identity={identity} initialTaskId={taskId} /> : <Alert type="warning" title={t('当前没有任务中心读取入口权限。')} />}
  </CorePage>;
}

function OriginalTaskReader({ identity, initialTaskId }: { identity: string; initialTaskId?: string }) {
  const { session, aiTaskCenterApi } = useRentalAssistantContext(), host = useCorePageHost(), { t, locale } = useAiManagementLocale();
  const queryClient = useQueryClient(), reader = useId();
  const recordRead = useOriginalTaskReadRecorder(host.page.coreId, host.page.definition.id);
  const auth = session.useAuthStore(), [selection, setSelection] = useState(() => createTaskSelection(initialTaskId ?? null, 0));
  const activeSelection = useRef(selection);
  const [selectionDeadline, setSelectionDeadline] = useState(selection.until), deadlineRef = useRef(selection.until);
  const publishDeadline = (until: number) => { deadlineRef.current = until; setSelectionDeadline(until); };
  const [orderLink, setOrderLink] = useState<OriginalOrderLink>(), orderLinkRef = useRef<OriginalOrderLink | undefined>(undefined);
  const [selectedResultId, setSelectedResultId] = useState<string>(), resultChoice = useRef<string | undefined>(undefined);
  const [resultChoices, setResultChoices] = useState<{ selection: OriginalTaskSelection;
    items: Array<{ resultId: string; runId: string; sequence: number }> }>();
  const publishOrderLink = useCallback((value?: OriginalOrderLink) => {
    orderLinkRef.current = value;
    setOrderLink(value);
  }, []);
  const [position, setPosition] = useState({ page: 0, cursors: [firstHistoryPage], generation: 0, restarted: false });
  const requestedPosition = useRef(position);
  const anchor = position.cursors[position.page];
  const anchorCurrent = () => anchor.until > performance.now();
  const [detailRevision, setDetailRevision] = useState(0);
  const [revoked, setRevoked] = useState(false), denied = useRef(false), mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    // Hide/show can be batched into one React render. Invalidate the old reader
    // immediately; the parent's visibility revision creates the next lifetime.
    const invalidate = () => { mounted.current = false; activeSelection.current.abort.abort(); };
    document.addEventListener('visibilitychange', invalidate);
    return () => { mounted.current = false; document.removeEventListener('visibilitychange', invalidate); };
  }, []);
  const pageCurrent = () => {
    const now = session.useAuthStore.getState();
    return mounted.current && !document.hidden && now.sessionVerified && !!now.token && !!now.user && !now.user.isSaasAdmin && !now.user.mustChangePassword
      && !!now.tenant?.tenantId && !!now.currentWorkspaceId && host.canAccess(host.page.coreId, host.page.definition.permissions)
      && identity === JSON.stringify([session.currentSessionEpoch(), now.tenant?.tenantId, now.currentWorkspaceId, now.user, host.lifetimeKey]);
  };
  const current = () => !denied.current && pageCurrent();
  const listCurrent = () => current() && requestedPosition.current === position;
  const movePage = (page: number, cursors = position.cursors, restarted = false) => {
    if (!listCurrent()) return;
    if (!cursors[page]) return;
    if (cursors[page].until <= performance.now() || page > 0 && !anchorCurrent()) {
      page = 0; cursors = [firstHistoryPage]; restarted = true;
    }
    const next = { page, cursors, generation: position.generation + 1, restarted };
    requestedPosition.current = next;
    setPosition(next);
  };
  const deny = () => { denied.current = true; activeSelection.current.abort.abort(); if (mounted.current) setRevoked(true); };
  const selectionCurrent = (owner = selection) => current() && activeSelection.current === owner
    && !owner.abort.signal.aborted && deadlineRef.current > performance.now();
  const expired = selection.taskId !== null && selectionDeadline <= performance.now();
  const selected = expired ? null : selection.taskId;
  useOriginalTaskReadExpiry(selectionDeadline, deadline => {
    const owner = activeSelection.current;
    if (current() && owner === selection && deadlineRef.current === deadline) owner.abort.abort();
  });
  const recheckDetail = () => { if (selectionCurrent()) setDetailRevision(value => value + 1); };
  const checked = async <T,>(signal: AbortSignal, read: (active: AbortSignal, live: () => boolean) => Promise<T>,
    { taskSelection, optionalTaskId, isList = false }: { taskSelection?: OriginalTaskSelection; optionalTaskId?: string; isList?: boolean } = {}): Promise<T> => {
    const active = AbortSignal.any([signal, session.currentSessionSignal(), ...(taskSelection ? [taskSelection.abort.signal] : [])]);
    const live = () => !active.aborted && (isList ? listCurrent() : current()) && (!taskSelection || selectionCurrent(taskSelection));
    if (!live()) throw Error('AI_SCOPE_CHANGED');
    try { const result = await read(active, live); if (!live()) throw Error('AI_SCOPE_CHANGED'); return result; }
    catch (error) {
      if (!live()) throw Error('AI_SCOPE_CHANGED');
      if (!conversationReadAccessDenied(error)) throw error;
      // A list page can be refused because just one row policy changed. It
      // cannot determine whether a separately authorized detail is readable.
      if (isList && originalSourceFailure('snapshot', error) === 'not_granted') throw error;
      if (optionalTaskId && originalSourceFailure('snapshot', error) === 'not_granted') {
        // A denied linked field must not withdraw the task if the task itself
        // still answers under the same current subject and scope.
        try { validateTaskCenterSnapshot(await aiTaskCenterApi.snapshot(optionalTaskId, active), optionalTaskId); }
        catch (scopeError) {
          if (live()) {
            if (originalSourceFailure('snapshot', scopeError)) recheckDetail();
            else if (conversationReadAccessDenied(scopeError)) deny();
          }
          throw scopeError;
        }
        if (!live()) throw Error('AI_SCOPE_CHANGED');
      } else deny();
      throw error;
    }
  };
  const readSelected = async <T,>(taskId: string, signal: AbortSignal, read: (active: AbortSignal, live: () => boolean) => Promise<T>,
    optional = false): Promise<T> => {
    if (selection.taskId !== taskId) throw Error('AI_SCOPE_CHANGED');
    return checked(signal, read, { taskSelection: selection, optionalTaskId: optional ? taskId : undefined });
  };
  const openTask = (taskId: string) => {
    if (!current() || initialTaskId && taskId !== initialTaskId) return;
    const previous = activeSelection.current;
    const next = createTaskSelection(taskId, previous.generation + 1);
    activeSelection.current = next;
    publishDeadline(next.until);
    previous.abort.abort();
    resultChoice.current = undefined; setSelectedResultId(undefined); setResultChoices(undefined);
    if (orderLinkRef.current) publishOrderLink();
    setSelection(next);
  };
  const command: AiTaskMetadataQueryDraft = { limit: 20, initiatorId: auth.user!.id,
    ...(anchor.cursor ? { cursor: anchor.cursor } : {}) };
  const listKey = ['original-task-history', reader, identity, command, position.generation];
  const list = useQuery<OriginalTaskListRead>({ queryKey: listKey, enabled: !revoked && !initialTaskId && anchorCurrent(),
    retry: false, gcTime: 0, networkMode: 'always', refetchOnWindowFocus: false, refetchOnReconnect: false, meta: { liveRefresh: false },
    queryFn: ({ signal }) => checked(signal, async active => {
      if (!anchorCurrent()) throw Error('AI_REVISION_CONFLICT');
      const started = performance.now();
      const page = await aiTaskCenterApi.list(command, active);
      if (!anchorCurrent()) throw Error('AI_REVISION_CONFLICT');
      if (!isAiTaskMetadataPage(page, command) || page.nextCursor && position.cursors.some(value => value.cursor === page.nextCursor)) throw Error('AI_RESOURCE_UNAVAILABLE');
      return { window: bindAiTaskMetadataWindow(page, started, ORIGINAL_TASK_METADATA_READ_WINDOW_MS),
        until: started + ORIGINAL_TASK_METADATA_READ_WINDOW_MS };
    }, { isList: true }) });
  const restartList = () => {
    if (initialTaskId || !listCurrent()) return;
    void queryClient.cancelQueries({ queryKey: listKey, exact: true });
    movePage(0, [firstHistoryPage], true);
  };
  useOriginalTaskReadExpiry(initialTaskId ? Infinity : anchor.until, () => {
    if (!anchorCurrent()) restartList();
  });
  useEffect(() => {
    const failure = list.error as { code?: string; message?: string; response?: { data?: { code?: string } } } | null;
    const staleCursor = [failure?.code, failure?.response?.data?.code, failure?.message]
      .some(code => ['AI_INVALID_INPUT', 'AI_REVISION_CONFLICT'].includes(code ?? ''));
    if (position.page > 0 && staleCursor) restartList();
  }, [list.error, position]);
  const retryList = () => {
    if (initialTaskId || !listCurrent()) return;
    if (!anchorCurrent()) restartList();
    else void list.refetch();
  };
  const listObserved = !initialTaskId && list.isSuccess && listCurrent() ? list.data : undefined;
  const projectList = (observed: OriginalTaskListRead) => {
    const now = performance.now();
    return observed.until > now ? projectAiTaskMetadataWindow(observed.window, now) : undefined;
  };
  const listView = listObserved && projectList(listObserved);
  const listExpired = !!listObserved && (!listView || listView.needsRecheck);
  useOriginalTaskReadExpiry(listObserved && listView ? Math.min(listObserved.until, listView.nextExpiry) : Infinity, () => {});
  const latestList = () => {
    const cached = queryClient.getQueryState<OriginalTaskListRead>(listKey);
    return !initialTaskId && listCurrent() && cached?.status === 'success' && cached.fetchStatus === 'idle' && cached.data
      ? projectList(cached.data) : undefined;
  };
  const readTask = useCallback<AiTaskDetailReader>((taskId, _context, signal) => readSelected(taskId, signal, async (active, live) => {
    const detailLive = () => live() && resultChoice.current === selectedResultId;
    if (!detailLive()) throw Error('AI_SCOPE_CHANGED');
    setResultChoices(undefined);
    if (orderLinkRef.current) publishOrderLink();
    const detail = await readOriginalTaskDetail(aiTaskCenterApi, taskId, auth.user!.id, active, detailLive, selectedResultId);
    if (!detailLive()) throw Error('AI_SCOPE_CHANGED');
    // The field readers still reauthorize themselves. No field may outlive the
    // original Task summary's known deadline or the current page's read window.
    if (detail.metadataUntil < deadlineRef.current) publishDeadline(detail.metadataUntil);
    if (!detailLive()) throw Error('AI_SCOPE_CHANGED');
    const authorizedTask = detail.kind === 'summary' ? detail.task : detail.snapshot;
    if (authorizedTask.sceneCode === 'order_explanation') publishOrderLink({ selection, sceneVersion: authorizedTask.sceneVersion });
    recordRead(taskId, detailLive);
    const text = (zh: string, en: string) => locale === 'en-US' ? en : zh;
    if (detail.kind === 'summary') {
      const row = detail.task;
      return { task: { id: row.taskId, status: displayStatus(row.status), scene: row.sceneCode, updatedAt: row.updatedAt },
        retryOriginalReads: detail.issue === 'unavailable', factRows: [
          { label: text('任务编号', 'Task ID'), value: row.taskId },
          { label: t('任务修订'), value: String(row.revision) },
          { label: text('最后更新', 'Last updated'), value: new Date(row.updatedAt).toLocaleString(locale) },
          { label: text('读取范围', 'Available detail'), value: detail.issue === 'not_granted'
            ? text('已核对原任务摘要。当前无权读取快照。', 'Original task summary verified. The snapshot is not accessible.')
            : text('已核对原任务摘要。快照暂无法读取。', 'Original task summary verified. The snapshot is temporarily unavailable.') },
        ] };
    }
    const { snapshot, result, coverage, eventIssue, resultIssue } = detail;
    if (['order_explanation', 'opening_diagnosis', 'quote_clarification'].includes(snapshot.sceneCode))
      setResultChoices({ selection, items: snapshot.steps.flatMap(step => step.kind === 'model' && step.resultId
        && ['succeeded', 'failed'].includes(step.status)
        && snapshot.steps.filter(candidate => candidate.resultId === step.resultId).length === 1
        ? [{ resultId: step.resultId, runId: step.runId, sequence: step.sequence }] : []) });
    const eventFact = eventIssue === 'not_granted' ? text('当前没有原事件读取权限。', 'Original events are not accessible.')
      : eventIssue ? text('原事件暂无法读取。', 'Original events are temporarily unavailable.')
        : t(coverage === 'reset_required' ? '历史游标已失效，仅核现存结果引用。'
          : coverage === 'first_page_only' ? '仅前50条保留事件，未加载后续。' : '当前保留事件，未证明完整业务历史。');
    const resultFact = resultIssue === 'not_granted' ? text('当前没有原结果正文读取权限。', 'The original result content is not accessible.')
      : resultIssue === 'unavailable' ? text('原结果暂无法读取。', 'The original result is temporarily unavailable.')
        : resultIssue === 'unknown' || result?.status === 'unknown'
          ? text('原结果待核对，可重新读取原记录。', 'The original result needs checking. You can read the existing record again.')
          : t(result?.status === 'available' ? 'AI文本不是业务执行证据。'
            : result?.status === 'stale' ? '事实已变化，旧正文不显示。'
              : result?.status === 'failed' ? '原步骤失败。' : '未读取到结果，不推断是否执行。');
    return { task: { id: taskId, status: displayStatus(snapshot.status), scene: snapshot.sceneCode, updatedAt: snapshot.updatedAt },
      steps: snapshot.steps.map(step => ({ id: step.stepId, taskId, status: step.status === 'pending' ? 'registered' : step.status,
        action: `${step.runId} / ${step.sequence}`, occurredAt: null })),
      confirmationSteps: snapshot.steps.filter(step => step.kind === 'confirmation').map(step => ({ runId: step.runId, stepId: step.stepId })),
      ...(result?.status === 'available' ? { modelText: result.text!.value, modelObservation: result } : {}),
      retryOriginalReads: eventIssue === 'unavailable' || resultIssue === 'unavailable' || resultIssue === 'unknown' || result?.status === 'unknown',
      factRows: [{ label: t('任务修订'), value: String(snapshot.revision) }, { label: t('持久事件水位'), value: snapshot.cursor },
        ...(result ? [{ label: text('结果定位', 'Result reference'), value: `${result.runId} / ${result.resultId}` }] : []),
        ...(selectedResultId ? [{ label: text('结果选择', 'Result selection'), value: text('按所选原步骤读取，不代表最新结果。',
          'Read from the selected original step; this does not identify the latest result.') }] : []),
        { label: t('事件范围'), value: eventFact }, { label: t('原结果'), value: resultFact }] };
  }), [identity, selection, locale, t, detailRevision, recordRead, publishOrderLink, selectedResultId]);
  const readConfirmation = useCallback<NonNullable<AiTaskWorkbenchProps['readConfirmation']>>((reference, signal) =>
    readSelected(reference.taskId, signal, active => aiTaskCenterApi.confirmation(reference, active), true), [identity, selection]);
  const readSource = useCallback<NonNullable<AiTaskWorkbenchProps['readSource']>>((reference, signal) =>
    readSelected(reference.taskId, signal, active => aiTaskCenterApi.source(reference, active), true), [identity, selection]);
  const rows = listView?.items;
  const back = initialTaskId && <Button onClick={() => { if (pageCurrent()) host.navigate(host.page.path); }}>
    {locale === 'en-US' ? 'Return to list' : '返回列表'}</Button>;
  if (revoked) return <>{back}<Alert type="warning" title={t('当前读取权限已失效，原内容已清除。')} /></>;
  const expiryNotice = expired ? <Alert type="warning"
    title={locale === 'en-US' ? 'Read this original task again to see its current details.' : '原详情已到期，请重新读取此任务。'}
    action={<Button onClick={() => { if (selection.taskId) openTask(selection.taskId); }}>
      {locale === 'en-US' ? 'Read original task again' : '重新读取原任务'}</Button>} /> : undefined;
  if (expired && initialTaskId) return <>{back}{expiryNotice}</>;
  return <>
    {back}{expiryNotice}
    {selected && (selectedResultId || resultChoices?.selection === selection && resultChoices.items.length > 1) && <div className="panel-toolbar">
      {resultChoices?.selection === selection && <Select<string> aria-label={locale === 'en-US' ? 'Original model result' : '原模型结果'}
        placeholder={locale === 'en-US' ? 'Choose a retained result' : '选择保留的原结果'} value={selectedResultId}
        options={resultChoices.items.map(item => ({ value: item.resultId,
          label: `${safeDisplayText(item.runId, 191)} / ${item.sequence} / ${safeDisplayText(item.resultId, 191)}` }))}
        onChange={value => {
          if (!selectionCurrent() || !resultChoices.items.some(item => item.resultId === value)) return;
          resultChoice.current = value; setSelectedResultId(value);
        }} />}
      {selectedResultId && <Button onClick={() => {
        if (!selectionCurrent()) return;
        resultChoice.current = undefined; setSelectedResultId(undefined);
      }}>{locale === 'en-US' ? 'Return to default result' : '返回默认结果'}</Button>}
    </div>}
    {!initialTaskId && position.restarted && <Alert type="warning" title={locale === 'en-US'
      ? 'The page link expired or changed. Reading again from the first page.' : '原分页依据已到期或变化，已从第一页重新读取。'} />}
    {listExpired && !!rows?.length && <Alert type="warning" title={t('部分原任务或续页已到期，请重新读取。')}
      action={<Button disabled={list.isFetching} onClick={retryList}>{t('重新读取')}</Button>} />}
    {!initialTaskId && position.page > 0 && (list.error || listExpired) && <Button disabled={list.isFetching}
      onClick={() => movePage(0, [firstHistoryPage])}>{t('返回第一页')}</Button>}
    <AiTaskWorkbench enabled visible showTaskList={!initialTaskId} translate={t} context={{ audience: 'operator', tenantId: auth.tenant!.tenantId, workspaceId: auth.currentWorkspaceId! }}
      tasks={rows?.map(row => ({ id: row.taskId, status: displayStatus(row.status), scene: row.sceneCode, updatedAt: row.updatedAt }))}
      loading={list.isPending} paging={list.isFetching} error={list.error ? t('原任务列表读取失败，请重试。')
        : listExpired && !rows?.length ? t('原任务列表已到期，请重新读取。') : null}
      page={position.page + 1} hasNext={!!listView?.nextCursor} selectedTaskId={selected}
      onSelectTask={taskId => { if (latestList()?.items.some(row => row.taskId === taskId)) openTask(taskId); }}
      onRetry={retryList}
      onPageChange={page => {
        const latest = latestList(), next = page - 1;
        if (!latest || next < 0 || next > position.page + 1 || next === position.page) return;
        if (next < position.page) movePage(next);
        else if (latest.nextCursor && !position.cursors.some(value => value.cursor === latest.nextCursor)) {
          const continuation = queryClient.getQueryData<OriginalTaskListRead>(listKey)?.window.next;
          if (continuation?.cursor === latest.nextCursor)
            movePage(next, [...position.cursors.slice(0, next), continuation]);
        }
      }}
      readTask={readTask} readConfirmation={readConfirmation} readSource={readSource}
      onResync={taskId => { if (selection.taskId !== taskId || !selectionCurrent()) throw Error('AI_SCOPE_CHANGED'); }} />
    {selected && orderLink?.selection === selection && <OriginalTaskOrderLink key={`order:${selection.generation}`} taskId={selected}
      sceneVersion={orderLink.sceneVersion} selectionSignal={selection.abort.signal}
      current={() => orderLinkRef.current === orderLink && selectionCurrent(orderLink.selection)} />}
    {selected && <OriginalTaskEvents key={`events:${selection.generation}`} taskId={selected}
      selectionSignal={selection.abort.signal} current={selectionCurrent} />}
    {selected && <OriginalTaskReceipts key={selection.generation} taskId={selected} identity={identity}
      selectionSignal={selection.abort.signal} current={selectionCurrent} onAccessDenied={recheckDetail} />}
    {selected && <OriginalTaskAccounting key={`usage:${selection.generation}`} taskId={selected}
      selectionSignal={selection.abort.signal} current={selectionCurrent} />}
  </>;
}

/** The original event reader reauthorizes every cursor request. This panel
 * keeps only page cursors; event bodies are discarded when the selected Task
 * or current session changes, and reading never resumes or executes a Task. */
function OriginalTaskEvents({ taskId, selectionSignal, current }: {
  taskId: string; selectionSignal: AbortSignal; current: () => boolean;
}) {
  const { session, aiTaskCenterApi } = useRentalAssistantContext(), { locale, t } = useAiManagementLocale();
  type EventPage = { value: AiTaskEventPageDraft; after: string };
  const [page, setPage] = useState<EventPage>();
  const [position, setPosition] = useState('0');
  const [previous, setPrevious] = useState<string[]>([]);
  const [reset, setReset] = useState<AiTaskEventResetDraft['reason'] | 'invalid_cursor'>();
  const [failed, setFailed] = useState<'not_granted' | 'unavailable'>();
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const live = useRef(current); live.current = current;
  useEffect(() => () => { request.current?.abort(); }, []);
  const read = async (after = '0', prior: string[] = []) => {
    if (request.current || selectionSignal.aborted || !live.current()) throw Error('AI_SCOPE_CHANGED');
    const controller = new AbortController(); request.current = controller;
    const signal = AbortSignal.any([controller.signal, selectionSignal, session.currentSessionSignal()]);
    const check = () => { if (signal.aborted || request.current !== controller || !live.current()) throw Error('AI_SCOPE_CHANGED'); };
    setBusy(true); setFailed(undefined); setPage(undefined); setReset(undefined);
    setPosition(after); setPrevious(prior);
    try {
      check();
      // read_events rechecks its own current policy before and after the
      // transaction. Requiring snapshot would additionally require terminal
      // step permission and incorrectly gate independently readable events.
      const response = await aiTaskCenterApi.events(taskId, after, signal);
      check();
      if (!validateAiLeafSchemaValue(AI_TASK_OBSERVATION_DRAFT_SCHEMAS.AiTaskEventsObservationDraft, response,
        AI_TASK_OBSERVATION_DRAFT_SCHEMAS) || response.taskId !== taskId) throw Error('AI_RESOURCE_UNAVAILABLE');
      if ('status' in response) {
        setPosition('0'); setPrevious([]); setReset(response.reason); return;
      }
      if (response.events.length > 50 || response.hasMore && response.events.length === 0) throw Error('AI_RESOURCE_UNAVAILABLE');
      let cursor = BigInt(after), revision = 0;
      for (const event of response.events) {
        const next = BigInt(event.cursor);
        if (event.taskId !== taskId || next <= cursor || event.taskRevision < revision) throw Error('AI_REVISION_CONFLICT');
        if (event.type === 'access.revoked') throw Error(event.data.code);
        cursor = next; revision = event.taskRevision;
      }
      if (response.nextCursor !== cursor.toString()) throw Error('AI_RESOURCE_UNAVAILABLE');
      setPage({ value: response, after });
    } catch (error) {
      if (!signal.aborted && live.current()) {
        const fault = error as { code?: unknown; message?: unknown; response?: { data?: { code?: unknown } } } | null;
        const code = fault?.response?.data?.code ?? fault?.code ?? fault?.message;
        if (after !== '0' && (code === 'AI_INVALID_INPUT' || code === 'AI_REVISION_CONFLICT')) {
          // The server rejected this continuation anchor. Do not replay it on
          // Retry; return to the original first page and require a fresh read.
          setPosition('0'); setPrevious([]); setReset('invalid_cursor');
          return;
        }
        setFailed(originalSourceFailure('events', error) === 'not_granted' ? 'not_granted' : 'unavailable');
      }
      throw error;
    } finally { if (request.current === controller) { request.current = null; if (!signal.aborted) setBusy(false); } }
  };
  const text = (zh: string, en: string) => locale === 'en-US' ? en : t(zh);
  const eventTitle = (type: AiTaskEventPageDraft['events'][number]['type']) => ({
    'task.transition': text('任务状态变化', 'Task state changed'),
    'step.registered': text('任务步骤已登记', 'Task step registered'),
    'step.changed': text('任务步骤状态变化', 'Task step state changed'),
    'task.output_ready': text('原结果已登记', 'Original result registered'),
    'task.input_refreshed': text('补充问题已更新', 'Input request updated'),
    'access.revoked': text('原读取权限已撤销', 'Original read access revoked'),
  })[type];
  const statusLabel = (status: string) => ({
    queued: text('已登记', 'Registered'), running: text('执行中', 'Running'),
    pending: text('待执行', 'Pending'), succeeded: text('已成功', 'Succeeded'),
    waiting_input: text('等待补充', 'Waiting for input'), waiting_confirmation: text('等待确认', 'Waiting for confirmation'),
    waiting_external: text('等待外部结果', 'Waiting for external result'),
    cancel_requested: text('已请求取消', 'Cancellation requested'), partially_succeeded: text('部分成功', 'Partially succeeded'),
    failed: text('已失败', 'Failed'), cancelled: text('已取消', 'Cancelled'),
    unknown: text('结果待核对', 'Outcome unknown'),
  } as Record<string, string>)[status] ?? text('状态待核对', 'State unconfirmed');
  const eventDetail = (event: AiTaskEventPageDraft['events'][number]) => {
    const ref = (value: string) => safeDisplayText(value, 191);
    switch (event.type) {
      case 'task.transition': return `${statusLabel(event.data.from)} → ${statusLabel(event.data.to)}`;
      case 'step.registered': return `${ref(event.data.runId)} · ${ref(event.data.stepId)} · ${event.data.sequence}`;
      case 'step.changed': return `${ref(event.data.runId)} · ${ref(event.data.stepId)} · ${statusLabel(event.data.status)}`;
      case 'task.output_ready': return ref(event.data.resultId);
      case 'task.input_refreshed': return `${ref(event.data.requestId)} · ${event.data.previousRevision} → ${event.data.revision}`;
      default: return '';
    }
  };
  if (selectionSignal.aborted || !current()) return null;
  return <section aria-label={text('原任务事件', 'Original task events')} aria-busy={busy} style={{ overflowWrap: 'anywhere' }}>
    <div className="panel-toolbar">
      <ActionButton label={page || position !== '0' ? text('重读原事件页', 'Read this event page again') : text('读取原任务事件', 'Read original task events')}
        disabled={busy} onAction={() => read(position, previous)} />
      {position !== '0' && <ActionButton disabled={busy} label={text('返回记录首页', 'Return to the first page')} onAction={() => read()} />}
      {previous.length > 0 && <ActionButton disabled={busy} label={text('上一页', 'Previous page')}
        onAction={() => read(previous.at(-1), previous.slice(0, -1))} />}
      {page?.value.hasMore && <ActionButton disabled={busy} label={text('读取后续记录', 'Read later events')}
        onAction={() => read(page.value.nextCursor, [...previous, page.after].slice(-100))} />}
    </div>
    {reset && <p role="status">{reset === 'cursor_expired'
      ? text('这段原历史已无法续读，可重新读取首页；不会补造丢失事件。', 'This event history can no longer be continued. Read again from the first page; missing events cannot be recovered here.')
      : reset === 'invalid_cursor' ? text('原事件续读依据已失效，已回到首页；请重新读取，不能补造遗漏事件。',
        'The original event continuation is no longer valid. Start again from the first page; missing events cannot be recreated.')
        : text('当前版本不支持读取此原事件。', 'This version cannot read these original events.')}</p>}
    {failed && <Alert type="warning" title={failed === 'not_granted'
      ? text('当前没有原事件读取权限。', 'Original events are not accessible.')
      : text('原任务事件暂无法读取，请重试。', 'Original events could not be read. Try again.')} />}
    {page && (page.value.events.length ? <ol className="agent-original-record">{page.value.events.map(event => <li key={event.cursor}>
      <strong>{eventTitle(event.type)}</strong>
      <p className="muted"><time dateTime={event.occurredAt}>{new Date(event.occurredAt).toLocaleString(locale)}</time>
        {' · '}{text('任务修订', 'Task revision')} {event.taskRevision}</p><p>{eventDetail(event)}</p>
    </li>)}</ol> : <p role="status">{text('本页未读到原事件。', 'No original events were read on this page.')}</p>)}
  </section>;
}

function OriginalTaskAccounting({ taskId, selectionSignal, current }: { taskId: string; selectionSignal: AbortSignal; current: () => boolean }) {
  const { session, aiTaskCenterApi } = useRentalAssistantContext(), { locale } = useAiManagementLocale();
  const text = (zh: string, en: string) => locale === 'en-US' ? en : zh;
  const [observation, setObservation] = useState<{ status: 'limit' | 'unconfirmed' | 'pending' | 'verified'; observedAt: string }>();
  const [issue, setIssue] = useState<'not_granted' | 'unavailable'>();
  const flight = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => { const old = flight.current; flight.current = null; old?.abort(); }, []);
  const read = async () => {
    if (flight.current || selectionSignal.aborted || !current()) throw Error('AI_SCOPE_CHANGED');
    const controller = new AbortController(); flight.current = controller;
    const signal = AbortSignal.any([controller.signal, selectionSignal, session.currentSessionSignal()]);
    const live = () => flight.current === controller && !signal.aborted && current();
    setObservation(undefined); setIssue(undefined);
    try {
      if (!live()) throw Error('AI_SCOPE_CHANGED');
      // The ledger rechecks the owner, scope and original read_step_terminal
      // policy. A separate denial must not invalidate the visible receipt.
      const value = validateTaskUsageSummary(await aiTaskCenterApi.usageSummary(taskId, signal), taskId);
      if (!live()) throw Error('AI_SCOPE_CHANGED');
      setObservation({ observedAt: value.observedAt, status: value.state === 'limit_exceeded' ? 'limit'
        : !value.invocationCount ? 'unconfirmed' : value.accountingComplete ? 'verified' : 'pending' });
    } catch (error) {
      if (live()) setIssue(originalSourceFailure('snapshot', error) === 'not_granted' ? 'not_granted' : 'unavailable');
      throw error;
    } finally { if (flight.current === controller) flight.current = null; }
  };
  const label = text('原任务用量账', 'Original task usage');
  if (selectionSignal.aborted) return null;
  const visible = current();
  return <section aria-label={label}>
    <ActionButton intent="review" label={text('核对原用量账', 'Check original usage')} onAction={read} />
    {visible && issue && <Alert type="warning" title={issue === 'not_granted'
      ? text('当前无权读取原用量账。', 'You do not have access to the original usage records.')
      : text('原用量账暂无法核对，可重试。', 'Original usage is temporarily unavailable. Try again.')} />}
    {visible && observation && <p role="status">{label} · {observation.status === 'pending'
      ? text('仍有未核项', 'Accounting still pending') : observation.status === 'verified'
        ? text('已核对登记调用的账目', 'Recorded invocations reconciled') : observation.status === 'limit'
          ? text('超出读取范围，尚未核全', 'Read limit exceeded; accounting not verified')
          : text('未核到登记调用，不能确认用量或费用', 'No registered invocations verified; usage and cost remain unconfirmed')}
      {' · '}{new Date(observation.observedAt).toLocaleString(locale)}</p>}
  </section>;
}

const receiptLocatorKey = ({ taskId, taskRevision, steps }: AiTaskBusinessLocatorPageDraft) =>
  JSON.stringify([taskId, taskRevision, steps.map(step => [step.runId, step.stepId, step.sequence, step.revision, step.status])]);

/** 收据先按当前权限定位原确认步骤，再读各自原业务结果。 */
function OriginalTaskReceipts({ taskId, identity, selectionSignal, current, onAccessDenied }: {
  taskId: string; identity: string; selectionSignal: AbortSignal; current(): boolean; onAccessDenied(): void;
}) {
  const { session, aiTaskCenterApi } = useRentalAssistantContext(), { t, locale } = useAiManagementLocale();
  const [result, setResult] = useState<{ steps: TaskHumanStep[]; observations: Record<string, AiTaskBusinessObservationDraft>;
    unavailable: boolean; withheld: boolean; locatorKey: string } | null>(null);
  const [failed, setFailed] = useState(false), request = useRef<AbortController | null>(null);
  const live = useRef(current); live.current = current;
  useEffect(() => () => { request.current?.abort(); }, []);
  const recheckTask = () => {
    if (!live.current() || request.current) return;
    const controller = new AbortController(); request.current = controller;
    const signal = AbortSignal.any([controller.signal, session.currentSessionSignal(), selectionSignal]);
    void aiTaskCenterApi.businessLocators(taskId, signal).then(value => {
      if (signal.aborted || !live.current()) return;
      const key = receiptLocatorKey(value);
      setResult(previous => previous?.locatorKey === key ? previous : null);
    }).catch(error => {
      if (signal.aborted || !live.current()) return;
      setResult(null); setFailed(true);
      if (conversationReadAccessDenied(error)) onAccessDenied();
    }).finally(() => { if (request.current === controller) request.current = null; });
  };
  return <section aria-label={t('原业务收据')}>
    <ActionButton label={t('读取原业务收据')} pendingLabel={t('正在核对')} onAction={async () => {
      if (!live.current() || request.current) throw Error('AI_SCOPE_CHANGED');
      const controller = new AbortController(); request.current = controller;
      const signal = AbortSignal.any([controller.signal, session.currentSessionSignal(), selectionSignal]);
      const check = () => { if (signal.aborted || !live.current()) throw Error('AI_SCOPE_CHANGED'); };
      setResult(null); setFailed(false);
      try {
        check();
        const before = await aiTaskCenterApi.businessLocators(taskId, signal);
        check();
        const steps = before.steps.map(step => ({ ...step, taskId }));
        const observations: Record<string, AiTaskBusinessObservationDraft> = {};
        let unavailable = before.incomplete, withheld = false;
        for (const step of steps) {
          check(); const query = taskHumanStepQuery(taskId, step);
          try { const value = await aiTaskCenterApi.business(query, signal); check();
            if (!originalBusinessObservation(value, query)) throw Error('AI_RESOURCE_UNAVAILABLE');
            observations[taskHumanStepKey(step)] = value;
          } catch (error) {
            check();
            if (conversationReadAccessDenied(error)) withheld = true;
            else unavailable = true;
          }
        }
        const after = await aiTaskCenterApi.businessLocators(taskId, signal);
        check();
        const locatorKey = receiptLocatorKey(after);
        if (receiptLocatorKey(before) !== locatorKey) throw Error('AI_REVISION_CONFLICT');
        setResult({ steps, observations, unavailable: unavailable || after.incomplete, withheld, locatorKey });
      } catch (error) { if (!signal.aborted && live.current()) { setResult(null); setFailed(true);
        if (conversationReadAccessDenied(error)) onAccessDenied(); } throw error;
      } finally { if (request.current === controller) request.current = null; }
    }} />
    {failed && <Alert type="warning" title={t('原业务收据读取失败，请重新读取。')} />}
    {result && current() && <>
      {result.unavailable && <Alert type="warning" title={locale === 'en-US'
        ? 'Some original business receipts could not be checked. The list may be limited or temporarily incomplete; an item missing here does not prove that its receipt does not exist.'
        : '部分原业务收据未能核对；列表可能受读取范围或暂时不可用影响。此处未显示不代表原收据不存在。'} />}
      {result.withheld && <Alert type="warning" title={locale === 'en-US'
        ? 'Some original business receipts are not accessible.' : '部分原业务收据当前无权读取。'} />}
      {!result.steps.length && !result.unavailable && <p>{locale === 'en-US'
        ? 'There are no original receipts you can check here.' : '当前没有可核对的原业务收据。'}</p>}
      <TaskActionResults {...result} identity={identity} current={current} onAccessDenied={recheckTask}
        onReceiptUnavailable={step => {
          if (!live.current()) return;
          const key = taskHumanStepKey(step);
          setResult(previous => {
            if (!previous?.observations[key]) return previous;
            const observations = { ...previous.observations };
            delete observations[key];
            return { ...previous, observations, unavailable: true };
          });
        }} />
    </>}
  </section>;
}
