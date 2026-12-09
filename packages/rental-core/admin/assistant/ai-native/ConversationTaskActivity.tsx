/** The original Task event reader supplies this history. Reading and paging
 * leave the current command, approval and result selection untouched. */
import { useLayoutEffect, useRef, useState } from 'react';
import { AI_CONVERSATION_DRAFT_VERSION, AI_TASK_OBSERVATION_DRAFT_SCHEMAS, validateAiConversationAdmissionDraft,
  type AiConversationTurnObservationDraft, type AiTaskEventDraft, type AiTaskEventPageDraft, type AiTaskEventResetDraft,
  type AiTaskSnapshotDraft, type AiStepStatusDraft } from '@rental-os/shared';
import { validateAiLeafSchemaValue } from '@rental-os/platform-contracts/ai-gateway';
import { ActionButton, Alert } from '@rental-os/platform-admin/ui';
import { formatTimestamp } from '@rental-os/rental-legacy-ai-admin/source/ai-native/formatters';
import { useAiManagementLocale } from '@rental-os/rental-legacy-ai-admin/source/ai-native/management-locale';
import { safeDisplayText } from '@rental-os/rental-legacy-ai-admin/source/ai-native/safe-display';
import { validateTaskCenterSnapshotProgress } from '@rental-os/rental-legacy-ai-admin/source/ai-native/task-center-reader';
import { displaySame } from '@rental-os/rental-legacy-ai-admin/source/ai-native/workbench-display-host';
import { useRentalAssistant } from '../host';
import { conversationReadAccessDenied } from './conversation-read-errors';

type EventResponse = AiTaskEventPageDraft | AiTaskEventResetDraft;
export type ActivityReceiptStep = Pick<Extract<AiTaskEventDraft, { type: 'step.changed' }>['data'], 'runId' | 'stepId' | 'stepRevision'>;
type EventPage = { state: 'page'; value: AiTaskEventPageDraft };
type View = EventPage | { state: 'reset'; reason: AiTaskEventResetDraft['reason'] };
type Navigation = { owner: string; after: string; previous: string[] };
const firstPage = (owner: string): Navigation => ({ owner, after: '0', previous: [] });
type Label = (zh: string, en: string) => string;
type TaskStatusLabel = (status: AiTaskSnapshotDraft['status']) => string;
const stepLabels: Record<AiStepStatusDraft, [string, string]> = {
  pending: ['待执行', 'Pending'], running: ['执行中', 'Running'], succeeded: ['步骤成功', 'Step succeeded'],
  failed: ['步骤失败', 'Step failed'], unknown: ['结果待核对', 'Outcome unknown'], cancelled: ['步骤已取消', 'Step cancelled'],
};

function validatePage(value: EventResponse, task: AiTaskSnapshotDraft, after: string) {
  const schemas = AI_TASK_OBSERVATION_DRAFT_SCHEMAS;
  if (!validateAiLeafSchemaValue(schemas.AiTaskEventsObservationDraft, value, schemas) || value.taskId !== task.taskId)
    throw Error('AI_RESOURCE_UNAVAILABLE');
  if ('status' in value) return value;
  if (value.events.length > 50 || value.hasMore && value.events.length === 0) throw Error('AI_RESOURCE_UNAVAILABLE');
  const limit = BigInt(task.cursor);
  let cursor = BigInt(after), revision = 0;
  for (const event of value.events) {
    const next = BigInt(event.cursor);
    if (next <= cursor || next > limit || event.taskRevision < revision || event.taskRevision > task.revision)
      throw Error('AI_REVISION_CONFLICT');
    if (event.type === 'access.revoked') throw Error(event.data.code);
    cursor = next; revision = event.taskRevision;
  }
  if (value.nextCursor !== cursor.toString() || value.hasMore && cursor >= limit) throw Error('AI_RESOURCE_UNAVAILABLE');
  return value;
}

function eventLine(event: AiTaskEventDraft, label: Label, describeTaskStatus: TaskStatusLabel): { title: string; detail?: string } {
  const ref = (value: string) => safeDisplayText(value, 191);
  switch (event.type) {
    case 'task.transition': return { title: label('任务状态变化', 'Task state changed'),
      detail: `${describeTaskStatus(event.data.from)} → ${describeTaskStatus(event.data.to)}` };
    case 'step.registered': return { title: label(`已登记步骤 ${event.data.sequence}`, `Step ${event.data.sequence} registered`),
      detail: `${ref(event.data.runId)} · ${ref(event.data.stepId)}` };
    case 'step.changed': return { title: label(...stepLabels[event.data.status]), detail: `${ref(event.data.runId)} · ${ref(event.data.stepId)}` };
    case 'task.output_ready': return { title: label('原结果已登记', 'Original result registered'), detail: ref(event.data.resultId) };
    case 'task.input_refreshed': return { title: label('补充问题已更新', 'Input request updated'),
      detail: `${ref(event.data.requestId)} · ${event.data.previousRevision} → ${event.data.revision}` };
    default: return { title: label('任务记录不可读取', 'Task record unavailable') };
  }
}

export function ConversationTaskActivity({ identity, conversationId, turn, snapshot, current, onAccessDenied, describeTaskStatus,
  canOpenResult, onOpenResult, visible = true }: {
  identity: string; conversationId: string; turn: AiConversationTurnObservationDraft; snapshot: AiTaskSnapshotDraft;
  current(): boolean; onAccessDenied(): void; describeTaskStatus: TaskStatusLabel;
  canOpenResult(resultId: string): boolean; onOpenResult(resultId: string): Promise<void>;
  visible?: boolean;
}) {
  const { aiConversationsApi, aiTaskCenterApi, currentSessionSignal, currentSessionEpoch } = useRentalAssistant();
  const { locale, t } = useAiManagementLocale();
  const label: Label = (zh, en) => locale === 'en-US' ? en : t(zh);
  const session = currentSessionSignal(), epoch = currentSessionEpoch();
  const owner = JSON.stringify([identity, conversationId, turn, epoch]);
  const live = useRef({ owner, current, snapshot, onAccessDenied, visible }); live.current = { owner, current, snapshot, onAccessDenied, visible };
  const [view, setView] = useState<{ owner: string; value: View | null }>({ owner, value: null });
  const [navigation, setNavigation] = useState(() => firstPage(owner));
  const pageLocation = navigation.owner === owner ? navigation : firstPage(owner);
  const [busy, setBusy] = useState(false), [failure, setFailure] = useState(false);
  const mounted = useRef(false), flight = useRef<AbortController | null>(null);
  const active = () => mounted.current && live.current.owner === owner && live.current.visible && !document.hidden && !session.aborted
    && currentSessionEpoch() === epoch && live.current.current();
  useLayoutEffect(() => { setNavigation(firstPage(owner)); }, [owner, session]);
  useLayoutEffect(() => {
    const clear = () => {
      flight.current?.abort(); flight.current = null; setView({ owner, value: null }); setBusy(false); setFailure(false);
    };
    const hide = () => { if (document.hidden) clear(); };
    const revoke = () => { clear(); setNavigation(firstPage(owner)); };
    mounted.current = true; clear();
    document.addEventListener('visibilitychange', hide); session.addEventListener('abort', revoke);
    return () => {
      mounted.current = false; flight.current?.abort(); flight.current = null;
      document.removeEventListener('visibilitychange', hide); session.removeEventListener('abort', revoke);
    };
  }, [owner, session, visible]);

  const read = async (after = '0', previous: string[] = []) => {
    const taskId = turn.task?.taskId;
    if (!taskId || !active() || flight.current) throw Error('AI_SCOPE_CHANGED');
    const controller = new AbortController(); flight.current = controller;
    const signal = AbortSignal.any([session, controller.signal]);
    const ownsRead = () => flight.current === controller && !signal.aborted && active();
    const check = () => { if (!ownsRead()) throw Error('AI_SCOPE_CHANGED'); };
    const verifyAdmission = async () => {
      const query = { draftVersion: AI_CONVERSATION_DRAFT_VERSION, conversationId, admissionKey: turn.admissionKey };
      const value = await aiConversationsApi.admission(query, signal); check();
      if (!validateAiConversationAdmissionDraft(value, query) || !displaySame(value.result, turn)) throw Error('AI_REVISION_CONFLICT');
    };
    const readSnapshot = async (baseline: AiTaskSnapshotDraft) => {
      const value = await aiTaskCenterApi.snapshot(taskId, signal); check();
      const checked = validateTaskCenterSnapshotProgress(value, baseline);
      if (checked.taskId !== taskId || checked.sceneCode !== turn.capabilityCode || checked.sceneVersion !== turn.capabilityVersion)
        throw Error('AI_REVISION_CONFLICT');
      return checked;
    };
    // Only the cursor stack survives folding. No event body is reused as
    // authority for a new page or after returning from another pane.
    setNavigation({ owner, after, previous }); setView({ owner, value: null });
    setBusy(true); setFailure(false);
    try {
      await verifyAdmission();
      const before = await readSnapshot(live.current.snapshot);
      const value = await aiTaskCenterApi.events(taskId, after, signal); check();
      await verifyAdmission();
      const latest = await readSnapshot(before);
      const page = validatePage(value, latest, after);
      if ('status' in page) setNavigation(firstPage(owner));
      setView({ owner, value: 'status' in page ? { state: 'reset', reason: page.reason }
        : { state: 'page', value: page } });
    } catch (error) {
      if (ownsRead()) {
        const denied = conversationReadAccessDenied(error);
        setFailure(true);
        if (denied) { setNavigation(firstPage(owner)); live.current.onAccessDenied(); }
      }
      throw error;
    } finally { if (flight.current === controller) { flight.current = null; if (mounted.current) setBusy(false); } }
  };

  const shown = view.owner === owner && active() ? view.value : null;
  const heading = label('原任务事件', 'Original task events');
  const page = shown?.state === 'page' ? shown : null, prior = pageLocation.previous.at(-1);
  const next = page && (page.value.hasMore || BigInt(snapshot.cursor) > BigInt(page.value.nextCursor));
  return <section hidden={!visible} inert={!visible} aria-label={heading} aria-busy={busy} style={{ overflowWrap: 'anywhere' }}>
    <h4>{heading}</h4>
    <div className="panel-toolbar">
      <ActionButton variant="secondary" label={shown || pageLocation.after !== '0'
        ? label('重读当前记录页', 'Read this event page again') : label('读取原任务事件', 'Read task events')}
        disabled={busy} onAction={() => read(pageLocation.after, pageLocation.previous)} />
      {pageLocation.after !== '0' && <ActionButton variant="secondary" label={label('返回记录首页', 'Return to the first page')}
        disabled={busy} onAction={() => read()} />}
      {prior !== undefined && <ActionButton variant="secondary" label={label('上一页', 'Previous page')} disabled={busy}
        onAction={() => read(prior, pageLocation.previous.slice(0, -1))} />}
      {page && next && <ActionButton variant="secondary" label={label('读取后续记录', 'Read later events')} disabled={busy}
        onAction={() => read(page.value.nextCursor, [...pageLocation.previous, pageLocation.after])} />}
    </div>
    {failure && <Alert type="warning" title={label('原任务事件暂时无法读取。', 'The original task events could not be read.')} />}
    {shown?.state === 'reset' && <p role="status">{shown.reason === 'cursor_expired'
      ? label('这段原历史已无法续读。当前状态可在上方核对。', 'This part of the event history is unavailable. Check the current state above.')
      : label('当前版本无法读取该任务的事件。', 'This version cannot read the task events.')}</p>}
    {page && (page.value.events.length ? <ol className="agent-original-record">{page.value.events.map(event => {
      const item = eventLine(event, label, describeTaskStatus);
      return <li key={event.cursor}><strong>{item.title}</strong>
        <p className="muted"><time dateTime={event.occurredAt}>{formatTimestamp(event.occurredAt).value}</time>
          {' · '}{label('任务修订', 'Task revision')} {event.taskRevision}{item.detail && <> · {item.detail}</>}</p>
        {event.type === 'task.output_ready' && canOpenResult(event.data.resultId) && <ActionButton variant="secondary"
          label={label('查看原结果', 'Open original result')} successLabel={label('已定位原结果', 'Original result found')}
          onAction={() => onOpenResult(event.data.resultId)} />}
      </li>;
    })}</ol> : <p role="status">{label('本页未读到原事件。', 'No original events were read on this page.')}</p>)}
  </section>;
}
