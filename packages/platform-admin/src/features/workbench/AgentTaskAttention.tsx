/** Current original work items. Each registered source owns its own cursor,
 * errors and read authority. Opening rechecks the same item before navigating. */
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { corePageKey, corePageText } from '@rental-os/core-contracts';
import { CoreAiTaskWorkspaceReferenceSchema } from '@rental-os/core-contracts/ai';
import { aiTaskAttentionOriginals, projectAiTaskAttentionItem, type AiTaskAttentionItem,
  type AiTaskAttentionOriginal } from '@rental-os/platform-contracts';
import { usePlatformApplication } from '../../application-context';
import { useCoreSession } from '../../core/useCoreSession';
import { useLocale } from '../../app/locale';
import { QueryState } from '../../components/QueryState';
import { ActionButton, Alert, Button, DataTableText, Empty, ListSection, Table } from '../../components/ui';
import { useAdminRuntime, useAdminSession } from '../../runtime';
import { agentTaskWorkspacePath, canReadAgentTaskSource } from './agent-task-sources';
import type { AgentTaskSourceBinding } from './agent-task-collection-scope';
import { useAgentCapabilityDirectory } from './useAgentCapabilities';
import { agentTaskAttentionLabels, agentTaskAttentionPage, agentTaskAttentionPath, isUnexpiredAgentTaskAttention,
  readAgentTaskAttention, supportsAgentTaskAttention, type AgentAttentionSource, type AgentTaskAttentionRecordWindow } from './agent-task-attention-source';
import { useAgentTaskReadExpiry } from './useAgentTaskReadExpiry';

type AttentionPageRead = Awaited<ReturnType<typeof readAgentTaskAttention>>;
type PageCursor = { cursor?: string; until: number };
const firstPage: PageCursor = { until: Infinity };
const currentItem = (record: AgentTaskAttentionRecordWindow) => projectAiTaskAttentionItem(record.item.task,
  record.originals.filter(({ original, until }) => isUnexpiredAgentTaskAttention(original, until)).map(({ original }) => original));
const originalsKey = (item: AiTaskAttentionItem) => JSON.stringify(aiTaskAttentionOriginals(item)
  .map(original => [original.kind, original.id, original.revision, original.expiresAt]));
const sameItem = (left: AiTaskAttentionItem, right: AiTaskAttentionItem) => left.task.taskId === right.task.taskId
  && left.task.revision === right.task.revision && left.task.status === right.task.status
  && left.task.sceneCode === right.task.sceneCode && left.task.sceneVersion === right.task.sceneVersion
  && left.task.createdAt === right.task.createdAt && left.task.updatedAt === right.task.updatedAt
  && left.task.cancelRequestedAt === right.task.cancelRequestedAt
  && originalsKey(left) === originalsKey(right);
const containsItem = (read: AttentionPageRead | undefined, expected: AiTaskAttentionItem) => read?.records.some(record => {
  if (record.until <= performance.now() || record.item.task.taskId !== expected.task.taskId) return false;
  const current = currentItem(record);
  return current !== null && sameItem(current, expected);
}) === true;

const containsOriginal = (read: AttentionPageRead | undefined, item: AiTaskAttentionItem, expected: AiTaskAttentionOriginal) => {
  const record = read?.records.find(value => value.item.task.taskId === item.task.taskId);
  return record?.originals.some(({ original, until }) => original.kind === expected.kind && original.id === expected.id
    && original.revision === expected.revision && isUnexpiredAgentTaskAttention(original, until)) === true;
};

export function AgentTaskAttention({ readers, scopeKey, preview = false }: {
  readers: readonly AgentTaskSourceBinding[]; scopeKey: string; preview?: boolean;
}) {
  const { locale } = useLocale(), text = (zh: string, en: string) => locale === 'en-US' ? en : zh;
  const available = readers.flatMap(({ source, ...binding }) => supportsAgentTaskAttention(source) ? [{ source, ...binding }] : []);
  return available.length ? <>
    {available.map(({ source, generation, container, scopeCurrent }) => <AttentionResults key={generation} source={source}
      bindingGeneration={generation} container={container} scopeCurrent={scopeCurrent} scopeKey={scopeKey} preview={preview} />)}
    {available.length !== readers.length && <p className="agent-subtitle">{text('部分任务来源不提供原待办。', 'Some task sources do not provide original work items.')}</p>}
    {!preview && !available.some(({ source }) => source.attentionKinds.includes('handoff')) && <p className="agent-subtitle">
      {text('当前范围尚未接入人工接管请求。', 'Manual handoff requests are not connected in this scope.')}</p>}
  </> : <Empty description={text('当前范围尚未接入原待处理事项', 'Original work items are not connected in this scope')} />;
}

function AttentionResults({ source, bindingGeneration, scopeKey, preview, container, scopeCurrent }: {
  source: AgentAttentionSource; bindingGeneration: number; scopeKey: string; preview: boolean;
  container: AgentTaskSourceBinding['container']; scopeCurrent(): boolean;
}) {
  const options = usePlatformApplication(), cores = useCoreSession(), capabilities = useAgentCapabilityDirectory();
  const runtime = useAdminRuntime(), session = useAdminSession(), queryClient = useQueryClient(), navigate = useNavigate();
  const { locale } = useLocale(), text = (zh: string, en: string) => locale === 'en-US' ? en : zh;
  const epoch = runtime.currentSessionEpoch(), tenantId = session.tenant?.tenantId, subjectId = session.user?.id;
  const user = JSON.stringify(session.user), pages = options.pages!, pageKey = corePageKey(source.coreId, source.pageId), registered = pages.get(pageKey);
  const originalPage = agentTaskAttentionPage(source, pages);
  const sourceTitle = `${cores.data?.cores.find(entry => entry.core.id === source.coreId)?.core.name ?? source.coreId} · ${corePageText(source.label, locale)}`;
  const canOpenConversation = Boolean(options.agentWorkspace && options.agentWorkspaceChat && !options.agentPage);
  const reader = useId();
  const lifetime = useRef(false), opening = useRef<{ controller: AbortController; current(): boolean } | null>(null), invalidation = useRef(0);
  const [generation, setGeneration] = useState(0), [openingId, setOpeningId] = useState<string | null>(null);
  const [cursors, setCursors] = useState<PageCursor[]>([firstPage]);
  const [expiryTick, setExpiryTick] = useState(0);
  const abortOpening = () => {
    const flight = opening.current;
    if (!flight) return;
    opening.current = null;
    flight.controller.abort();
    if (lifetime.current) setOpeningId(null);
  };
  useLayoutEffect(() => {
    lifetime.current = true;
    // Reject captured reads immediately, before React commits the new page
    // lifetime; a quick hide/show must not revive an old item or navigation.
    const invalidate = () => { abortOpening(); setGeneration(++invalidation.current); };
    document.addEventListener('visibilitychange', invalidate);
    return () => { lifetime.current = false; abortOpening();
      document.removeEventListener('visibilitychange', invalidate); };
  }, []);
  const current = () => {
    if (!lifetime.current || document.hidden || invalidation.current !== generation || runtime.currentSessionEpoch() !== epoch) return false;
    const live = runtime.getSession();
    return Boolean(live.sessionVerified && subjectId && tenantId && live.tenant?.tenantId === tenantId && live.user?.id === subjectId
      && !live.user.isSaasAdmin && !live.user.mustChangePassword && user === JSON.stringify(live.user) && registered
      && pages.get(pageKey) === registered && options.agentTaskSources?.includes(source)
      && originalPage === agentTaskAttentionPage(source, pages)
      && scopeCurrent()
      && canReadAgentTaskSource(source, pages, cores.canAccess, cores.canReadPage));
  };
  const movePage = (next: PageCursor[]) => {
    if (!current() || !(next.at(-1)!.until > performance.now())) return;
    abortOpening();
    setCursors(next);
    // Keep a late answer or click from a previous cursor out even when the
    // next render returns to a cursor that was previously displayed.
    setGeneration(++invalidation.current);
  };
  const position = cursors.at(-1)!, { cursor } = position;
  const cursorCurrent = () => position.until > performance.now();
  const cursorExpired = !cursorCurrent();
  const queryKey = ['agent-task-attention', reader, scopeKey, source.coreId, source.id, bindingGeneration, cursor, generation];
  const query = useQuery<AttentionPageRead>({ queryKey, enabled: !cursorExpired, retry: false, gcTime: 0, networkMode: 'always',
    refetchOnWindowFocus: 'always', refetchOnReconnect: 'always',
    meta: { liveRefresh: false },
    queryFn: async ({ signal }) => {
      // A request started just before expiry also has to return under the
      // same live cursor; a late response cannot renew this page's position.
      const currentPage = () => current() && cursorCurrent();
      const read = await readAgentTaskAttention(source, cursor ? { cursor } : {}, AbortSignal.any([signal, runtime.currentSessionSignal()]), currentPage);
      if (!currentPage()) throw Error('AI_SCOPE_CHANGED');
      if (read.page.nextCursor && cursors.some(value => value.cursor === read.page.nextCursor)) throw Error('AI_RESOURCE_UNAVAILABLE');
      return read;
    } });
  const read = query.isSuccess ? query.data : undefined;
  const now = performance.now();
  const expired = read !== undefined && read.until <= now;
  const page = read && !expired && current() ? read.page : undefined;
  const readyRead = () => {
    const latest = queryClient.getQueryState<AttentionPageRead>(queryKey);
    return current() && latest?.status === 'success' && latest.fetchStatus === 'idle' && latest.data
      && latest.data.until > performance.now() ? latest.data : undefined;
  };
  const visibleRecords = page && read ? read.records.filter(record => record.until > now) : [];
  const nextCursor = read && page?.nextCursor && position.until > now && read.continuationUntil > now ? page.nextCursor : null;
  const projectedRows = visibleRecords.map(currentItem);
  const needsRecheck = Boolean(page && (visibleRecords.length < page.items.length || page.nextCursor !== nextCursor
    || projectedRows.some((item, index) => !item || originalsKey(item) !== originalsKey(visibleRecords[index].item))));
  const previous = cursors.at(-2), previousExpired = !!previous && previous.until <= now;
  const authorityDeadline = Math.min(read && !expired ? read.until : Infinity, ...visibleRecords.map(record => record.until),
    read && nextCursor ? read.continuationUntil : Infinity, previous && !previousExpired ? previous.until : Infinity,
    position.until > now ? position.until : Infinity);
  useAgentTaskReadExpiry(authorityDeadline, () => {
    const latest = queryClient.getQueryState<AttentionPageRead>(queryKey);
    if (!current()) return;
    if (!cursorCurrent() && latest?.fetchStatus === 'fetching') void queryClient.cancelQueries({ queryKey, exact: true });
    if (!read || latest?.status !== 'success' || latest.data !== read) return;
    if (opening.current && !opening.current.current()) abortOpening();
    // An in-flight or offline refresh cannot keep the previous page visible.
    if (read.until <= performance.now() && position.until > performance.now() && latest.fetchStatus === 'idle' && navigator.onLine)
      void query.refetch({ cancelRefetch: false });
  });
  const freshRows = projectedRows.filter((item): item is AiTaskAttentionItem => item !== null);
  const rows = preview ? freshRows.slice(0, 3) : freshRows;
  const nextExpiry = Math.min(...visibleRecords.flatMap(record => record.originals
    .filter(({ original, until }) => original.expiresAt !== null && until > now).map(({ until }) => until)));
  useEffect(() => {
    if (!Number.isFinite(nextExpiry) || !current()) return;
    const timer = window.setTimeout(() => {
      if (!current()) return;
      const flight = opening.current;
      if (flight && !flight.current()) abortOpening();
      setExpiryTick(value => value + 1);
    }, Math.min(2147483647, Math.max(1, Math.ceil(nextExpiry - performance.now()))));
    return () => window.clearTimeout(timer);
  }, [nextExpiry, expiryTick, generation, cursor]);
  useLayoutEffect(() => {
    const flight = opening.current;
    if (flight && !flight.current()) abortOpening();
  }, [read, rows]);
  const open = async (item: AiTaskAttentionItem, original?: AiTaskAttentionOriginal) => {
    const controller = new AbortController(), signal = AbortSignal.any([controller.signal, runtime.currentSessionSignal()]);
    let renewed: AttentionPageRead | undefined;
    const live = () => !signal.aborted && readyRead() === read && containsItem(read, item) && (!original || containsOriginal(read, item, original))
      && (!renewed || containsItem(renewed, item) && (!original || containsOriginal(renewed, item, original)));
    if (opening.current || !read || !live()) throw Error('AI_SCOPE_CHANGED');
    opening.current = { controller, current: live };
    setOpeningId(item.task.taskId);
    try {
      if (originalPage && tenantId) {
        renewed = await readAgentTaskAttention(source, { taskId: item.task.taskId }, signal, live);
        if (!live()) throw Error('AI_REVISION_CONFLICT');
        // With an independent original page, an item or task-group link needs
        // no conversation binding and cannot auto-open a different review.
        navigate(original
          ? agentTaskAttentionPath(originalPage, source, { coreId: source.coreId, tenantId, container }, item.task, original)
          : `${originalPage.path}?taskId=${encodeURIComponent(item.task.taskId)}`);
        return;
      }
      const reference = CoreAiTaskWorkspaceReferenceSchema.parse(await source.workspace(item.task.taskId, signal, live));
      if (!live() || reference.taskId !== item.task.taskId || reference.sceneCode !== item.task.sceneCode
        || reference.sceneVersion !== item.task.sceneVersion) throw Error('AI_SCOPE_CHANGED');
      // The workspace lookup may wait on another source. Confirm the exact
      // original item after it returns, just before leaving this page.
      renewed = await readAgentTaskAttention(source, { taskId: item.task.taskId }, signal, live);
      if (!live()) throw Error('AI_REVISION_CONFLICT');
      navigate(agentTaskWorkspacePath(source, reference, pages, capabilities.data, preset => canOpenConversation && capabilities.isCurrent(preset),
        page => pages.get(page.key) === page && cores.canAccess(page.coreId, page.definition.permissions)));
    } catch (error) {
      if (current() && !signal.aborted) setGeneration(++invalidation.current);
      throw error;
    } finally {
      if (opening.current?.controller === controller) {
        opening.current = null;
        if (lifetime.current) setOpeningId(null);
      }
    }
  };
  const busy = query.isFetching || openingId !== null;
  const retry = () => {
    if (!current()) return;
    const failure = query.error as { code?: string; message?: string; response?: { data?: { code?: string } } } | null;
    const code = failure?.response?.data?.code ?? failure?.code ?? failure?.message;
    // Original task policy/version changes can reject a still-unexpired
    // continuation. Restart this source instead of replaying that anchor.
    if (!cursorCurrent() || cursor && (code === 'AI_INVALID_INPUT' || code === 'AI_REVISION_CONFLICT')) {
      movePage([firstPage]); return;
    }
    return query.refetch();
  };
  const originalLabel = (original: AiTaskAttentionOriginal, showId: boolean) => <DataTableText primary={text(...agentTaskAttentionLabels[original.kind])}
    secondary={original.expiresAt ? `${text('截止', 'Due')} ${new Date(original.expiresAt).toLocaleString(locale)}`
      : showId ? original.id : undefined} />;
  return <ListSection title={sourceTitle}>
    {cursorExpired && <Alert type="warning"
      title={text('原事项分页已到期，请从第一页重新读取', 'This work item page link has expired. Start again from the first page.')} />}
    {(query.error || previousExpired || cursorExpired) && cursors.length > 1 && <Button onClick={() => movePage([firstPage])}>
      {text('返回第一页', 'Back to first page')}</Button>}
    <QueryState loading={query.isPending && !cursorExpired} error={query.error} onRetry={retry}>
      {expired && current() && (query.isFetching
        ? <p role="status">{text('正在重新核对原事项…', 'Checking original items again…')}</p>
        : <Alert type="warning" title={text('上次核对已到期', 'The last check has expired')}
          action={<Button onClick={retry}>{text('重新核对', 'Check again')}</Button>} />)}
      {page && <>
        {(page.incomplete || needsRecheck) && <Alert type="warning" title={text('部分原事项或续页需重新核对', 'Some original items or the next page need checking')}
          action={<Button disabled={busy} onClick={retry}>{text('重试', 'Retry')}</Button>} />}
        <Table<AiTaskAttentionItem> rowKey={item => item.task.taskId} pagination={false} sorting={false} dataSource={rows} refreshing={query.isFetching}
          expandable={!preview && rows.some(item => item.additionalOriginals?.length) ? {
            rowExpandable: item => Boolean(item.additionalOriginals?.length),
            expandedRowRender: item => <Table<AiTaskAttentionOriginal> rowKey={original => JSON.stringify([original.kind, original.id])}
              dataSource={aiTaskAttentionOriginals(item)} sorting={false} pagination={{ pageSize: 10, showSizeChanger: false }}
              columns={[{ key: 'original', title: text('原事项', 'Original item'), render: (_, original) => originalLabel(original, true) },
                ...(originalPage ? [{ key: 'open', title: text('操作', 'Action'), render: (_: unknown, original: AiTaskAttentionOriginal) =>
                  <ActionButton variant="secondary" disabled={busy} label={text('查看原事项', 'View original item')}
                    onAction={() => open(item, original)} /> }] : [])]} />,
          } : undefined}
          onRefresh={retry} columns={[
            { key: 'task', title: text('原任务', 'Original task'), render: (_, item) => <DataTableText
              primary={source.sceneLabels?.[item.task.sceneCode] ? corePageText(source.sceneLabels[item.task.sceneCode], locale) : item.task.sceneCode}
              secondary={item.task.taskId} /> },
            { key: 'checkpoint', title: text('当前事项', 'Current item'), render: (_, item) => {
              const count = 1 + (item.additionalOriginals?.length ?? 0);
              return count === 1 ? originalLabel(item.original, !preview)
                : <DataTableText primary={text(`${count} 项原事项待核对`, `${count} original items need review`)} />;
            } },
            { key: 'open', title: text('操作', 'Action'), render: (_, item) => {
              const original = originalPage && !item.additionalOriginals?.length ? item.original : undefined;
              return <ActionButton variant="secondary" disabled={busy} label={original ? text('查看原事项', 'View original item')
                : text('打开原任务', 'Open original task')} onAction={() => open(item, original)} />;
            } },
          ]} locale={{ emptyText: page.incomplete || needsRecheck ? text('本页暂无已核对的事项', 'No verified items on this page')
          : text('本页没有当前有效的原事项', 'No active original items on this page') }} />
        {!preview && (cursors.length > 1 || nextCursor) && <div className="workbench-pager">
          <Button disabled={busy || !previous || previousExpired} onClick={() => { if (previous) movePage(cursors.slice(0, -1)); }}>
            {text('上一页', 'Previous')}</Button>
          <Button disabled={busy || !nextCursor} onClick={() => {
            const latest = readyRead(), next = latest?.page.nextCursor;
            if (cursorCurrent() && latest && next && latest.continuationUntil > performance.now() && !cursors.some(value => value.cursor === next))
              movePage([...cursors, { cursor: next, until: latest.continuationUntil }]);
          }}>{text('下一页', 'Next')}</Button>
        </div>}
      </>}
    </QueryState>
  </ListSection>;
}
