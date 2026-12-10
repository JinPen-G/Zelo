/** Closed related-task reader. Relation is selected by a trusted registered page,
 * never by URL permission claims. Metadata and optional timeline come from the
 * original Task reader; there are no model/body, approval or execution controls. */
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { CorePage, useCorePageHost, useOriginalTaskReadExpiry, useOriginalTaskReadRecorder } from '@rental-os/platform-admin/core';
import { Alert, Button, DataTableText, Table } from '@rental-os/platform-admin/ui';
import { useAiManagementLocale } from '@rental-os/rental-legacy-ai-admin/source/ai-native/management-locale';
import { bindAiTaskMetadataWindow, isAiTaskMetadataPage, projectAiTaskMetadataWindow, type AiTaskMetadataQueryDraft,
  type AiTaskMetadataWindow, type AiTaskReadRelation, type AiTaskRelatedRead } from '@rental-os/platform-contracts';
import { useRentalAssistantContext } from '../assistant/host';
import { conversationReadAccessDenied } from '../assistant/ai-native/conversation-read-errors';

const statusLabel: Record<string, string> = { queued: '已登记', running: '运行中', waiting_input: '等待补充',
  waiting_confirmation: '等待确认', waiting_external: '等待外部核对', cancel_requested: '取消已请求',
  cancelled: '已取消', succeeded: '已完成', partially_succeeded: '部分完成', failed: '失败', pending: '已登记', unknown: '待核对' };
const relatedDetailRecheckMs = 30_000;
type RelatedDetail = { value: AiTaskRelatedRead; metadataUntil: number; timelineUntil: number };
type HistoryCursor = { cursor?: string; until: number };
const firstHistoryPage: HistoryCursor = { until: Infinity };

function boundRelatedDetail(value: AiTaskRelatedRead, requestStarted: number): RelatedDetail {
  const { readValidity } = value;
  // Count the entire request against the server's remaining time. Browser
  // wall clock changes or a slow response cannot extend an observed grant.
  const end = (deadline: string | undefined) => requestStarted + (readValidity && deadline
    ? Math.min(relatedDetailRecheckMs, Date.parse(deadline) - Date.parse(readValidity.checkedAt)) : relatedDetailRecheckMs);
  return { value, metadataUntil: end(readValidity?.metadataUntil), timelineUntil: end(readValidity?.timelineUntil) };
}
export function RelatedTaskPage({ relation }: { relation: AiTaskReadRelation }) {
  const { session } = useRentalAssistantContext(), auth = session.useAuthStore(), host = useCorePageHost(), { t } = useAiManagementLocale();
  const [search] = useSearchParams(), requested = search.getAll('taskId');
  const taskId = requested.length === 1 && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,190}$(?![\s\S])/u.test(requested[0]) ? requested[0] : undefined;
  const [visibility, setVisibility] = useState({ visible: !document.hidden, revision: 0 });
  useEffect(() => { const change = () => setVisibility(value => ({ visible: !document.hidden, revision: value.revision + 1 }));
    document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change); }, []);
  const identity = JSON.stringify([session.currentSessionEpoch(), auth.tenant?.tenantId, auth.currentWorkspaceId, auth.user, host.lifetimeKey]);
  const permitted = auth.sessionVerified && !!auth.token && !!auth.user && !auth.user.isSaasAdmin && !auth.user.mustChangePassword
    && !!auth.tenant?.tenantId && !!auth.currentWorkspaceId
    && host.canAccess(host.page.coreId, host.page.definition.permissions);
  return <CorePage description={t('只显示当前获授权的原任务记录。')}>
    {requested.length > 0 && !taskId ? <Alert type="warning" title={t('原任务定位无效，未读取或执行任务。')} />
      : visibility.visible && permitted ? <RelatedTaskReader key={JSON.stringify([identity, taskId, relation, visibility.revision])} identity={identity}
        relation={relation} taskId={taskId} /> : <Alert type="warning" title={t('当前没有任务中心读取入口权限。')} />}
  </CorePage>;
}
function RelatedTaskReader({ identity, relation, taskId }: { identity: string; relation: AiTaskReadRelation; taskId?: string }) {
  const { session, aiTaskCenterApi } = useRentalAssistantContext(), host = useCorePageHost(), { t, locale } = useAiManagementLocale();
  const client = useQueryClient(), reader = useId();
  const recordRead = useOriginalTaskReadRecorder(host.page.coreId, host.page.definition.id);
  const [revoked, setRevoked] = useState(false);
  const [expiryTick, setExpiryTick] = useState(0);
  const [position, setPosition] = useState({ page: 0, cursors: [firstHistoryPage], generation: 0, restarted: false });
  const requestedPosition = useRef(position);
  const anchor = position.cursors[position.page];
  const anchorCurrent = () => anchor.until > performance.now();
  const mounted = useRef(false), denied = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    const invalidate = () => { mounted.current = false; };
    document.addEventListener('visibilitychange', invalidate);
    return () => { invalidate(); document.removeEventListener('visibilitychange', invalidate); };
  }, []);
  const pageCurrent = () => { const auth = session.useAuthStore.getState();
    return mounted.current && !document.hidden && auth.sessionVerified && !!auth.token && !!auth.user
      && !auth.user.isSaasAdmin && !auth.user.mustChangePassword && !!auth.tenant?.tenantId && !!auth.currentWorkspaceId
      && host.canAccess(host.page.coreId, host.page.definition.permissions)
      && identity === JSON.stringify([session.currentSessionEpoch(), auth.tenant?.tenantId, auth.currentWorkspaceId, auth.user, host.lifetimeKey]); };
  const current = () => !denied.current && pageCurrent();
  const listCurrent = () => requestedPosition.current === position && current();
  const movePage = (page: number, cursors = position.cursors, restarted = false) => {
    if (!listCurrent()) return;
    if (!cursors[page]) return;
    if (cursors[page].until <= performance.now() || page > 0 && !anchorCurrent()) {
      page = 0; cursors = [firstHistoryPage]; restarted = true;
    }
    // Retire the page before React commits the new cursor. Its late answers
    // and row handlers cannot affect the next page.
    const next = { page, cursors, generation: position.generation + 1, restarted };
    requestedPosition.current = next;
    setPosition(next);
  };
  const checked = async <T,>(signal: AbortSignal, read: (signal: AbortSignal) => Promise<T>, isRequested = current) => {
    const active = AbortSignal.any([signal, session.currentSessionSignal()]);
    const live = () => !active.aborted && isRequested();
    if (!live()) throw Error('AI_SCOPE_CHANGED');
    try { const value = await read(active); if (!live()) throw Error('AI_SCOPE_CHANGED'); return value; }
    catch (error) { if (live() && conversationReadAccessDenied(error)) { denied.current = true; setRevoked(true); }
      throw error; }
  };
  const command: AiTaskMetadataQueryDraft = { relation, limit: 20,
    ...(anchor.cursor ? { cursor: anchor.cursor } : {}) };
  const options = { retry: false as const, gcTime: 0, networkMode: 'always' as const,
    refetchOnWindowFocus: 'always' as const, refetchOnReconnect: 'always' as const,
    meta: { liveRefresh: false } };
  // Direct task links read the exact grant. A different row or a failing list
  // must not determine whether that original detail can be opened. History can
  // restore a Router key, but it cannot restore a closed reader's query.
  const listPrefix = ['related-task-history', reader, identity];
  const listKey = [...listPrefix, command, position.generation];
  const list = useQuery<AiTaskMetadataWindow>({ ...options, queryKey: listKey, enabled: !revoked && !taskId && anchorCurrent(),
    queryFn: ({ signal }) => checked(signal, async active => {
      if (!anchorCurrent()) throw Error('AI_REVISION_CONFLICT');
      const started = performance.now(), value = await aiTaskCenterApi.list(command, active);
      if (!anchorCurrent()) throw Error('AI_REVISION_CONFLICT');
      if (!isAiTaskMetadataPage(value, command) || value.nextCursor && position.cursors.some(item => item.cursor === value.nextCursor)) throw Error('AI_RESOURCE_UNAVAILABLE');
      return bindAiTaskMetadataWindow(value, started, relatedDetailRecheckMs);
    }, listCurrent) });
  const restartList = () => {
    if (taskId || !listCurrent()) return;
    void client.cancelQueries({ queryKey: listKey, exact: true });
    movePage(0, [firstHistoryPage], true);
  };
  useOriginalTaskReadExpiry(taskId ? Infinity : anchor.until, () => { if (!anchorCurrent()) restartList(); });
  useEffect(() => {
    const failure = list.error as { code?: string; message?: string; response?: { data?: { code?: string } } } | null;
    const staleCursor = [failure?.code, failure?.response?.data?.code, failure?.message]
      .some(code => ['AI_INVALID_INPUT', 'AI_REVISION_CONFLICT'].includes(code ?? ''));
    if (position.page > 0 && staleCursor) restartList();
  }, [list.error, position]);
  const retryList = () => {
    if (taskId || !listCurrent()) return;
    if (!anchorCurrent()) { restartList(); return; }
    return list.refetch();
  };
  const latestList = () => {
    if (!listCurrent()) return;
    const cached = client.getQueryState<AiTaskMetadataWindow>(listKey);
    return cached?.status === 'success' && cached.fetchStatus === 'idle' && !cached.error && cached.data
      ? projectAiTaskMetadataWindow(cached.data, performance.now()) : undefined;
  };
  const detailKey = ['related-task-detail', reader, identity, relation, taskId];
  const detail = useQuery<RelatedDetail>({ ...options, queryKey: detailKey, enabled: !revoked && !!taskId,
    queryFn: async ({ signal }) => {
      const started = performance.now();
      const value = await checked(signal, active => aiTaskCenterApi.relatedSnapshot(taskId!, relation, active));
      if (signal.aborted || !current()) throw Error('AI_SCOPE_CHANGED');
      const observed = boundRelatedDetail(value, started);
      if (observed.metadataUntil > performance.now()) recordRead(value.task.taskId,
        () => !signal.aborted && current() && observed.metadataUntil > performance.now());
      return observed;
    } });
  useEffect(() => {
    if (!revoked) return;
    client.removeQueries({ queryKey: listPrefix });
    client.removeQueries({ queryKey: detailKey, exact: true });
  }, [client, reader, identity, relation, revoked, taskId]);
  const listObserved = !taskId && !list.error && listCurrent() ? list.data : undefined, now = performance.now();
  const listView = listObserved ? projectAiTaskMetadataWindow(listObserved, now) : undefined;
  const rows = listView?.items ?? [];
  const observed = !detail.error && current() ? detail.data : undefined;
  const value = observed && observed.metadataUntil > now ? observed.value : undefined;
  const timeline = value?.timeline.state === 'available' && observed && observed.timelineUntil > now ? value.timeline : undefined;
  const nextCheck = taskId ? value && observed ? Math.min(observed.metadataUntil, timeline ? observed.timelineUntil : Infinity) : Infinity
    : listView?.nextExpiry ?? Infinity;
  useEffect(() => {
    if (!Number.isFinite(nextCheck)) return;
    const expire = () => {
      if (taskId ? !current() : !listCurrent()) return;
      setExpiryTick(value => value + 1);
      const cached = client.getQueryState(taskId ? detailKey : listKey);
      if (!taskId && !anchorCurrent()) { restartList(); return; }
      if (cached?.status === 'success' && cached.data === (taskId ? observed : listObserved)
        && cached.fetchStatus === 'idle' && performance.now() >= nextCheck)
        void (taskId ? detail.refetch({ cancelRefetch: false }) : list.refetch({ cancelRefetch: false }));
    };
    const timer = window.setTimeout(expire, Math.max(1, Math.ceil(nextCheck - performance.now())));
    return () => window.clearTimeout(timer);
  }, [nextCheck, observed, listObserved, expiryTick]);
  const back = <Button onClick={() => { if (pageCurrent()) host.navigate(host.page.path); }}>{t('返回列表')}</Button>;
  if (revoked) return <>{taskId && back}<Alert type="warning" title={t('当前读取权限已失效，原内容已清除。')} /></>;
  if (taskId) return <section aria-label={t('原任务记录')}>
    {back}
    <Button disabled={detail.isFetching} onClick={() => { if (current()) void detail.refetch(); }}>{t('重新读取')}</Button>
    {!value && detail.isFetching && <p role="status">{t('正在读取原任务')}</p>}
    {detail.error && <Alert type="warning" title={t('原任务详情当前无法读取，请重试。')} />}
    {observed && !value && !detail.isFetching && <Alert type="warning" title={locale === 'en-US'
      ? 'Read access could not be reconfirmed. Read the original task again.' : '读取权限暂未重新核对，请重新读取原任务。'} />}
    {value && <><p>{value.task.sceneCode} · {value.task.taskId} · {t(statusLabel[value.task.status] ?? value.task.status)}</p>
      {timeline ? <Table rowKey="stepId" dataSource={timeline.steps} pagination={false} sorting={false} columns={[
          { key: 'step', title: t('步骤'), render: (_, row) => `${row.runId} / ${row.sequence}` },
          { key: 'status', title: t('状态'), render: (_, row) => t(statusLabel[row.status] ?? row.status) },
        ]} /> : value.timeline.state === 'not_granted' ? <p>{locale === 'en-US'
        ? 'You can read the task summary. The timeline requires separate access.' : '可读取原任务摘要。时间线需要单独的读取权限。'}</p>
        : <Alert type="warning" title={locale === 'en-US'
          ? 'The timeline could not be verified. You can read it again.' : '时间线暂无法核对，可以重新读取。'} />}
      <p>{t('任务状态不证明业务完成。正文、业务收据及执行仍需各自原权限。')}</p></>}
  </section>;
  return <>
    {position.restarted && <Alert type="warning" title={locale === 'en-US'
      ? 'The page link expired or changed. Reading again from the first page.' : '原分页依据已到期或变化，已从第一页重新读取。'} />}
    {listView?.needsRecheck && <Alert type="warning" title={locale === 'en-US'
      ? 'Some original tasks or the next page need to be checked again.' : '部分原任务或续页需重新核对。'}
      action={<Button disabled={list.isFetching} onClick={retryList}>{t('重新读取')}</Button>} />}
    {list.error ? <Alert type="warning" title={t('原任务来源读取失败，请重试。')}
      action={<>{position.page > 0 && <Button onClick={() => movePage(0, [firstHistoryPage])}>{t('返回第一页')}</Button>}
        <Button onClick={retryList}>{t('重新读取')}</Button></>} />
      : <Table rowKey="taskId" dataSource={rows} pagination={false} sorting={false} loading={list.isPending}
        locale={listView?.needsRecheck ? { emptyText: locale === 'en-US' ? 'Original tasks need to be checked again' : '待重新核对原任务' } : undefined}
        refreshing={list.isFetching} onRefresh={retryList} columns={[
          { key: 'task', title: t('任务'), render: (_, row) => <DataTableText primary={row.sceneCode} secondary={row.taskId} /> },
          { key: 'status', title: t('状态'), render: (_, row) => t(statusLabel[row.status] ?? row.status) },
          { key: 'open', title: t('操作'), render: (_, row) => <Button disabled={list.isFetching} onClick={() => {
            if (!latestList()?.items.some(item => item.taskId === row.taskId && item.revision === row.revision && item.updatedAt === row.updatedAt)) return;
            host.navigate(`${host.page.path}?taskId=${encodeURIComponent(row.taskId)}`);
          }}>{t('查看任务')}</Button> },
        ]} />}
    <div className="workbench-pager">
      <Button disabled={!!list.error || list.isFetching || position.page === 0}
        onClick={() => { if (position.page > 0 && latestList()) movePage(position.page - 1); }}>{t('上一页')}</Button>
      <Button disabled={!!list.error || list.isFetching || !listView?.nextCursor} onClick={() => {
        const cursor = latestList()?.nextCursor;
        if (cursor && !position.cursors.some(value => value.cursor === cursor)) {
          const continuation = client.getQueryData<AiTaskMetadataWindow>(listKey)?.next;
          if (continuation?.cursor === cursor)
            movePage(position.page + 1, [...position.cursors.slice(0, position.page + 1), continuation]);
        }
      }}>{t('下一页')}</Button>
    </div>
  </>;
}
