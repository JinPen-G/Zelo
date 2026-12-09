/** 原任务的独立只读接点。只调用原列表、快照、事件、结果及收据读口；不挂载
 * 混合任务中心、显示回报器或审批/继续/恢复控件，不以新建配置代替历史读权限。 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { bindAiTaskMetadataWindow, isAiTaskMetadataPage, type AiTaskMetadataQueryDraft } from '@rental-os/platform-contracts';
import { AI_TASK_CENTER_ENTRY_PERMISSIONS, type AiTaskBusinessLocatorPageDraft, type AiTaskBusinessObservationDraft } from '@rental-os/shared';
import { CorePage, useCorePageHost, useOriginalTaskReadRecorder } from '@rental-os/platform-admin/core';
import { isTransientRefreshError } from '@rental-os/platform-admin/runtime';
import { ActionButton, Alert, Button } from '@rental-os/platform-admin/ui';
import { AiTaskWorkbench, type AiTaskDetailReader, type AiTaskWorkbenchProps } from '@rental-os/rental-legacy-ai-admin/source/ai-native/AiTaskWorkbench';
import { readTaskCenterDetail, validateTaskCenterSnapshot,
  type TaskCenterReadIssue } from '@rental-os/rental-legacy-ai-admin/source/ai-native/task-center-reader';
import { useAiManagementLocale } from '@rental-os/rental-legacy-ai-admin/source/ai-native/management-locale';
import { useRentalAssistantContext } from '../assistant/host';
import { conversationReadAccessDenied } from '../assistant/ai-native/conversation-read-errors';
import { originalBusinessObservation, TaskActionResults, taskHumanStepKey, taskHumanStepQuery,
  type TaskHumanStep } from '../assistant/ai-native/TaskHumanApproval';

const displayStatus = (status: string) => status === 'queued' ? 'registered' : status.startsWith('waiting_') ? 'waiting' : status;
type TaskCenterApi = ReturnType<typeof useRentalAssistantContext>['aiTaskCenterApi'];
type OriginalTaskSelection = { taskId: string | null; generation: number; abort: AbortController };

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

async function readOriginalTaskDetail(api: TaskCenterApi, taskId: string, subjectId: string, signal: AbortSignal, current: () => boolean) {
  try {
    const detail = await readTaskCenterDetail({ ...api, async snapshot(id, active) {
      try { return await api.snapshot(id, active); }
      catch (error) {
        const issue = originalSourceFailure('snapshot', error);
        if (!issue) throw error;
        throw new OriginalSnapshotIssue(issue);
      }
    } }, taskId, signal, current, originalSourceFailure);
    return { kind: 'detail' as const, ...detail };
  } catch (error) {
    if (!(error instanceof OriginalSnapshotIssue)) throw error;
    const check = () => { if (signal.aborted || !current()) throw Error('AI_SCOPE_CHANGED'); };
    // The snapshot requires original events and terminal-step access as well.
    // Reauthorize exactly this Task through the independent original metadata read.
    const query: AiTaskMetadataQueryDraft = { limit: 1, initiatorId: subjectId, taskIds: [taskId] };
    check();
    const started = performance.now(), page = await api.list(query, signal);
    check();
    if (!isAiTaskMetadataPage(page, query) || page.nextCursor !== null) throw Error('AI_RESOURCE_UNAVAILABLE');
    if (!page.items.length) throw Error('AI_ACCESS_DENIED');
    const { task, until } = bindAiTaskMetadataWindow(page, started, 30_000).records[0];
    if (!(until > performance.now())) throw Error('AI_SCOPE_CHANGED');
    return { kind: 'summary' as const, task, until, issue: error.issue };
  }
}

export function OriginalTaskPage() {
  const { session } = useRentalAssistantContext(), auth = session.useAuthStore(), host = useCorePageHost();
  const [search] = useSearchParams(), requested = search.getAll('taskId'), { t } = useAiManagementLocale();
  const taskId = requested.length === 1 && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,190}$/u.test(requested[0]) ? requested[0] : undefined;
  const [visibility, setVisibility] = useState({ visible: !document.hidden, revision: 0 });
  useEffect(() => { const change = () => setVisibility(value => ({ visible: !document.hidden, revision: value.revision + 1 }));
    document.addEventListener('visibilitychange', change); return () => document.removeEventListener('visibilitychange', change); }, []);
  const identity = JSON.stringify([session.currentSessionEpoch(), auth.tenant?.tenantId, auth.currentWorkspaceId, auth.user, host.lifetimeKey]);
  const permitted = auth.sessionVerified && !!auth.token && !!auth.user && !auth.user.isSaasAdmin && !auth.user.mustChangePassword
    && !!auth.tenant?.tenantId && !!auth.currentWorkspaceId && AI_TASK_CENTER_ENTRY_PERMISSIONS.some(auth.hasPermission)
    && host.canAccess(host.page.coreId, host.page.definition.permissions);
  return <CorePage description={t('只读取原任务、结果与收据。')}>
    {requested.length > 0 && !taskId ? <Alert type="warning" title={t('原任务定位无效，未读取或执行任务。')} />
      : permitted && visibility.visible ? <OriginalTaskReader key={JSON.stringify([identity, taskId, visibility.revision])}
        identity={identity} initialTaskId={taskId} /> : <Alert type="warning" title={t('当前没有任务中心读取入口权限。')} />}
  </CorePage>;
}

function OriginalTaskReader({ identity, initialTaskId }: { identity: string; initialTaskId?: string }) {
  const { session, aiTaskCenterApi } = useRentalAssistantContext(), host = useCorePageHost(), { t, locale } = useAiManagementLocale();
  const recordRead = useOriginalTaskReadRecorder(host.page.coreId, host.page.definition.id);
  const auth = session.useAuthStore(), [selection, setSelection] = useState<OriginalTaskSelection>(() => ({
    taskId: initialTaskId ?? null, generation: 0, abort: new AbortController(),
  }));
  const selected = selection.taskId, activeSelection = useRef(selection);
  const [position, setPosition] = useState({ page: 0, cursors: [undefined] as Array<string | undefined> });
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
      && AI_TASK_CENTER_ENTRY_PERMISSIONS.some(now.hasPermission) && host.canAccess(host.page.coreId, host.page.definition.permissions)
      && identity === JSON.stringify([session.currentSessionEpoch(), now.tenant?.tenantId, now.currentWorkspaceId, now.user, host.lifetimeKey]);
  };
  const current = () => !denied.current && pageCurrent();
  const deny = () => { denied.current = true; if (mounted.current) setRevoked(true); };
  const selectionCurrent = () => current() && activeSelection.current === selection && !selection.abort.signal.aborted;
  const recheckDetail = () => { if (selectionCurrent()) setDetailRevision(value => value + 1); };
  const checked = async <T,>(signal: AbortSignal, read: (active: AbortSignal, live: () => boolean) => Promise<T>,
    taskSelection?: OriginalTaskSelection, optionalTaskId?: string): Promise<T> => {
    const active = AbortSignal.any([signal, session.currentSessionSignal(), ...(taskSelection ? [taskSelection.abort.signal] : [])]);
    const live = () => !active.aborted && current() && (!taskSelection || activeSelection.current === taskSelection);
    if (!live()) throw Error('AI_SCOPE_CHANGED');
    try { const result = await read(active, live); if (!live()) throw Error('AI_SCOPE_CHANGED'); return result; }
    catch (error) {
      if (!live()) throw Error('AI_SCOPE_CHANGED');
      if (!conversationReadAccessDenied(error)) throw error;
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
    return checked(signal, read, selection, optional ? taskId : undefined);
  };
  const selectTask = (taskId: string) => {
    if (initialTaskId || !current()) return;
    const previous = activeSelection.current;
    const next = { taskId, generation: previous.generation + 1, abort: new AbortController() };
    activeSelection.current = next;
    previous.abort.abort();
    setSelection(next);
  };
  const command: AiTaskMetadataQueryDraft = { limit: 20, initiatorId: auth.user!.id,
    ...(position.cursors[position.page] ? { cursor: position.cursors[position.page] } : {}) };
  const list = useQuery({ queryKey: ['original-task-history', identity, command], enabled: !revoked && !initialTaskId,
    retry: false, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, meta: { liveRefresh: false },
    queryFn: ({ signal }) => checked(signal, async active => {
      const page = await aiTaskCenterApi.list(command, active);
      if (!isAiTaskMetadataPage(page, command) || page.nextCursor && page.nextCursor === command.cursor) throw Error('AI_RESOURCE_UNAVAILABLE');
      return page;
    }) });
  const readTask = useCallback<AiTaskDetailReader>((taskId, _context, signal) => readSelected(taskId, signal, async (active, live) => {
    const detail = await readOriginalTaskDetail(aiTaskCenterApi, taskId, auth.user!.id, active, live);
    if (!live()) throw Error('AI_SCOPE_CHANGED');
    recordRead(taskId, () => live() && (detail.kind !== 'summary' || detail.until > performance.now()));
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
        { label: t('事件范围'), value: eventFact }, { label: t('原结果'), value: resultFact }] };
  }), [identity, selection, locale, t, detailRevision, recordRead]);
  const readConfirmation = useCallback<NonNullable<AiTaskWorkbenchProps['readConfirmation']>>((reference, signal) =>
    readSelected(reference.taskId, signal, active => aiTaskCenterApi.confirmation(reference, active), true), [identity, selection]);
  const readSource = useCallback<NonNullable<AiTaskWorkbenchProps['readSource']>>((reference, signal) =>
    readSelected(reference.taskId, signal, active => aiTaskCenterApi.source(reference, active), true), [identity, selection]);
  const rows = !list.error && current() ? list.data?.items : undefined;
  const back = initialTaskId && <Button onClick={() => { if (pageCurrent()) host.navigate(host.page.path); }}>
    {locale === 'en-US' ? 'Return to list' : '返回列表'}</Button>;
  if (revoked) return <>{back}<Alert type="warning" title={t('当前读取权限已失效，原内容已清除。')} /></>;
  return <>
    {back}
    <AiTaskWorkbench enabled visible showTaskList={!initialTaskId} translate={t} context={{ audience: 'operator', tenantId: auth.tenant!.tenantId, workspaceId: auth.currentWorkspaceId! }}
      tasks={rows?.map(row => ({ id: row.taskId, status: displayStatus(row.status), scene: row.sceneCode, updatedAt: row.updatedAt }))}
      loading={list.isPending} paging={list.isFetching} error={list.error ? t('原任务列表读取失败，请重试。') : null}
      page={position.page + 1} hasNext={!!rows && !!list.data?.nextCursor} selectedTaskId={selected}
      onSelectTask={selectTask}
      onRetry={() => { if (!initialTaskId && current()) void list.refetch(); }}
      onPageChange={page => { if (initialTaskId || !current() || list.isFetching) return;
        const next = page - 1; if (next < 0 || next > position.page + 1) return;
        if (next <= position.page) setPosition(value => ({ ...value, page: next }));
        else if (list.data?.nextCursor && rows && !position.cursors.includes(list.data.nextCursor))
          setPosition(value => ({ page: next, cursors: [...value.cursors.slice(0, next), list.data!.nextCursor!] })); }}
      readTask={readTask} readConfirmation={readConfirmation} readSource={readSource}
      onResync={taskId => { if (selection.taskId !== taskId || !selectionCurrent()) throw Error('AI_SCOPE_CHANGED'); }} />
    {selected && <OriginalTaskReceipts key={selection.generation} taskId={selected} identity={identity}
      selectionSignal={selection.abort.signal} current={selectionCurrent} onAccessDenied={recheckDetail} />}
  </>;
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
      {result.unavailable && <Alert type="warning" title={t('部分原收据暂时不可读取，可重新核对。')} />}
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
