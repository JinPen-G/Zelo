/** The home preview displays only reauthorized original observations. Task
 * status remains separate from result readability and Core receipt evidence. */
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { corePageKey, corePageText } from '@rental-os/core-contracts';
import { bindAiTaskPreviewWindow, isAiTaskDeliveryPage, type AiTaskDeliveryItem, type AiTaskDeliveryKind, type AiTaskDeliveryPage,
  type AiTaskDeliverySource } from '@rental-os/platform-contracts';
import { usePlatformApplication } from '../../application-context';
import { useLocale } from '../../app/locale';
import { ActionButton, Alert, ListSection } from '../../components/ui';
import { useCoreSession } from '../../core/useCoreSession';
import { useAdminRuntime, useAdminSession } from '../../runtime';
import { AGENT_TASK_METADATA_READ_WINDOW_MS, agentTaskConversationPresets, canReadAgentTaskSource, resolveAgentTaskDestination,
  type PlatformAgentTaskSource } from './agent-task-sources';
import type { AgentTaskSourceBinding } from './agent-task-collection-scope';
import { useAgentCapabilityDirectory } from './useAgentCapabilities';
import { useAgentTaskReadExpiry } from './useAgentTaskReadExpiry';

type DeliverySource = PlatformAgentTaskSource & AiTaskDeliverySource;
type DeliveryRead = { page: AiTaskDeliveryPage } & ReturnType<typeof bindAiTaskPreviewWindow<AiTaskDeliveryItem>>;
const supportsDeliveries = (source: PlatformAgentTaskSource & Partial<AiTaskDeliverySource>): source is DeliverySource =>
  typeof source.readDeliveries === 'function';
const label: Record<AiTaskDeliveryKind, [string, string]> = {
  original_model_output: ['原分析可读', 'Original analysis available'], original_saved_output: ['原方案或草稿已核', 'Original output verified'],
  original_core_receipt: ['原业务收据已核', 'Original business receipt verified'], unresolved: ['原结果待核对', 'Original result needs checking'],
};

export function AgentTaskDeliveries({ readers, scopeKey }: { readers: readonly AgentTaskSourceBinding[]; scopeKey: string }) {
  const { locale } = useLocale(), english = locale === 'en-US';
  const available = readers.flatMap(({ source, ...binding }) => supportsDeliveries(source) ? [{ source, ...binding }] : []);
  const title = english ? 'Recent deliveries' : '最近交付';
  return <section aria-label={title}>
    <div className="agent-section-heading"><h3>{title}</h3></div>
    {available.map(({ source, generation, scopeCurrent }) => <DeliveryList key={generation} source={source} bindingGeneration={generation}
      scopeCurrent={scopeCurrent} scopeKey={scopeKey} />)}
    {available.length !== readers.length && <p className="agent-subtitle">{available.length
      ? (english ? 'Some sources only provide task records.' : '部分来源仅提供任务记录。')
      : (english ? 'Open an original task to check its results.' : '当前可进入原任务核对成果。')}</p>}
  </section>;
}

function DeliveryList({ source, bindingGeneration, scopeKey, scopeCurrent }: {
  source: DeliverySource; bindingGeneration: number; scopeKey: string; scopeCurrent(): boolean;
}) {
  const options = usePlatformApplication(), cores = useCoreSession(), capabilities = useAgentCapabilityDirectory();
  const runtime = useAdminRuntime(), session = useAdminSession(), client = useQueryClient(), navigate = useNavigate();
  const { locale } = useLocale(), text = (zh: string, en: string) => locale === 'en-US' ? en : zh;
  const epoch = runtime.currentSessionEpoch(), tenantId = session.tenant?.tenantId, subjectId = session.user?.id;
  const userKey = JSON.stringify(session.user), pages = options.pages!, pageKey = corePageKey(source.coreId, source.pageId), page = pages.get(pageKey);
  const coreName = cores.data?.cores.find(entry => entry.core.id === source.coreId)?.core.name ?? source.coreId;
  const reader = useId();
  const active = useRef(false), opening = useRef<{ controller: AbortController; current(): boolean } | null>(null), generation = useRef(0);
  const [version, setVersion] = useState(0), [openingId, setOpeningId] = useState<string | null>(null);
  const stopOpening = () => {
    const flight = opening.current;
    if (!flight) return;
    opening.current = null;
    flight.controller.abort();
    if (active.current) setOpeningId(null);
  };
  useLayoutEffect(() => {
    active.current = true;
    // End the captured read synchronously so a batched hide/show cannot restore
    // its observations or complete an old open action after returning.
    const invalidate = () => { stopOpening(); setVersion(++generation.current); };
    document.addEventListener('visibilitychange', invalidate);
    return () => { active.current = false; stopOpening();
      document.removeEventListener('visibilitychange', invalidate); };
  }, []);
  const current = () => {
    if (!active.current || document.hidden || generation.current !== version || runtime.currentSessionEpoch() !== epoch) return false;
    const live = runtime.getSession();
    return Boolean(live.sessionVerified && subjectId && tenantId && live.tenant?.tenantId === tenantId && live.user?.id === subjectId
      && !live.user.isSaasAdmin && !live.user.mustChangePassword && userKey === JSON.stringify(live.user) && page
      && pages.get(pageKey) === page && options.agentTaskSources?.includes(source)
      && scopeCurrent()
      && canReadAgentTaskSource(source, pages, cores.canAccess, cores.canReadPage));
  };
  const queryKey = ['agent-original-delivery', reader, scopeKey, source.coreId, source.id, bindingGeneration, version];
  const query = useQuery<DeliveryRead>({ queryKey, retry: false, gcTime: 0, networkMode: 'always', refetchOnWindowFocus: 'always',
    refetchOnReconnect: false, meta: { liveRefresh: false }, queryFn: async ({ signal }) => {
      const readSignal = AbortSignal.any([signal, runtime.currentSessionSignal()]);
      if (readSignal.aborted || !current()) throw Error('AI_SCOPE_CHANGED');
      const started = performance.now();
      const page = await source.readDeliveries(readSignal, current);
      if (readSignal.aborted || !current()) throw Error('AI_SCOPE_CHANGED');
      if (!isAiTaskDeliveryPage(page)) throw Error('AI_RESOURCE_UNAVAILABLE');
      const observed = bindAiTaskPreviewWindow(page, started, AGENT_TASK_METADATA_READ_WINDOW_MS);
      if (observed.until <= performance.now()) throw Error('AI_RESOURCE_UNAVAILABLE');
      return { page, ...observed };
    } });
  const read = query.isSuccess ? query.data : undefined;
  const now = performance.now(), expired = read !== undefined && read.until <= now;
  const data = read && !expired && current() ? read : undefined;
  const records = data?.records.filter(record => record.until > now) ?? [];
  const hasMore = !!data?.page.hasMore && data.continuationUntil > now;
  const needsRecheck = !!data && (records.length !== data.records.length || hasMore !== data.page.hasMore);
  const nextDeadline = Math.min(data?.until ?? Infinity, ...records.map(record => record.until),
    data && hasMore ? data.continuationUntil : Infinity);
  useAgentTaskReadExpiry(nextDeadline, () => {
    if (opening.current && !opening.current.current()) stopOpening();
  });
  useLayoutEffect(() => { if (opening.current && !opening.current.current()) stopOpening(); });
  const retry = async () => { if (current()) await query.refetch({ throwOnError: true }); };
  const open = async (item: AiTaskDeliveryItem) => {
    const controller = new AbortController(), signal = AbortSignal.any([controller.signal, runtime.currentSessionSignal()]);
    const valid = () => {
      const cached = client.getQueryState<DeliveryRead>(queryKey);
      return Boolean(!signal.aborted && current() && cached?.status === 'success' && cached.fetchStatus === 'idle'
        && read && cached.data === read && read.records.some(record => record.item === item && record.until > performance.now()));
    };
    if (opening.current || !read || !valid()) throw Error('AI_SCOPE_CHANGED');
    opening.current = { controller, current: valid };
    setOpeningId(item.task.taskId);
    try {
      const destination = await resolveAgentTaskDestination(source, item.task, { pages, presets: agentTaskConversationPresets(options, capabilities.data),
        isCapabilityCurrent: capabilities.isCurrent, canReadPage: cores.canReadPage, subjectId, signal, current: valid });
      if (!valid()) throw Error('AI_SCOPE_CHANGED');
      navigate(destination());
    } catch (error) {
      if (current() && !signal.aborted) setVersion(++generation.current);
      throw error;
    } finally {
      if (opening.current?.controller === controller) {
        opening.current = null;
        if (active.current) setOpeningId(null);
      }
    }
  };
  return <ListSection title={coreName}>
    {(query.isPending || !data && query.isFetching) && <p className="agent-source-empty" role="status">{text('正在核对原交付', 'Checking original deliveries')}</p>}
    {query.error && <Alert type="warning" title={text('此来源的原交付暂无法读取', 'This source’s original deliveries are unavailable')}
      action={<ActionButton variant="secondary" label={text('重试', 'Retry')} onAction={retry} />} />}
    {expired && current() && !query.isFetching && <Alert type="warning" title={text('上次核对已到期', 'The last check has expired')}
      action={<ActionButton variant="secondary" label={text('重新核对', 'Check again')} onAction={retry} />} />}
    {data && <>
      {data.page.incomplete && <p className="agent-subtitle">{text('部分原交付暂无法核对。', 'Some original deliveries could not be verified.')}</p>}
      {needsRecheck && <Alert type="warning" title={text('部分原交付或覆盖范围需重新核对', 'Some original deliveries or their coverage need checking')}
        action={<ActionButton variant="secondary" disabled={query.isFetching} label={text('重新核对', 'Check again')} onAction={retry} />} />}
      {records.length > 0 ? <ul className="agent-work-list">{records.map(({ item }) => <li key={item.task.taskId}>
        <div><span>{source.sceneLabels?.[item.task.sceneCode] ? corePageText(source.sceneLabels[item.task.sceneCode], locale) : item.task.sceneCode}</span>
          <p>{item.observations.map(value => text(...label[value.kind])).join(' · ')}</p>
          <p>{text('核对于', 'Checked')} {new Date(Math.max(...item.observations.map(value => Date.parse(value.observedAt)))).toLocaleString(locale)}</p></div>
        <ActionButton variant="secondary" disabled={openingId !== null || query.isFetching} label={text('打开原任务', 'Open original task')}
          onAction={() => open(item)} /></li>)}</ul>
        : !needsRecheck && <p className="agent-source-empty">{text('本次未核到可展示的原交付', 'No original deliveries were verified in this preview')}</p>}
      {hasMore && <p className="agent-subtitle">{text('此处显示最近核对的记录，更多原记录可在我的任务查看。',
        'This preview checks a limited set. Open My tasks for the full authorized history.')}</p>}
    </>}
  </ListSection>;
}
