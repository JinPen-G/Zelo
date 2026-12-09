import type { AiConversationsApi } from "../api/aiConversations";
import { useRentalAssistant } from "../host";
/** Original human controls in the console's existing work area. Sending a chat
 * never adopts candidates, approves an order or substitutes model text for Core. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { useNavigate } from "../host";
import { ActionButton, Button, Input, Select, Tabs } from "@rental-os/platform-admin/ui";
import type { AgentTaskPlanProps } from '@rental-os/platform-admin/core';
import { ContentTransition } from "@rental-os/platform-admin/source/components/workspace/ContentTransition";
import { ConversationOrderPicker } from '../ai-native/ConversationOrderPicker';
import { ConversationResult } from '../ai-native/ConversationResult';
import { ConversationResultHistory } from '../ai-native/ConversationResultHistory';
import { ConversationOriginalFiles } from '../ai-native/ConversationOriginalFiles';
import { ConversationModelRecord, type ConversationModelRecordHandle, type SavedResult } from '../ai-native/ConversationModelRecord';
import { ConversationQuoteConfirmation } from '../ai-native/ConversationQuoteConfirmation';
import { ConversationQuoteSelection } from '../ai-native/ConversationQuoteSelection';
import type { QuoteAnswerReference, ConfirmedQuoteSource } from '../ai-native/conversation-quote-confirmation-session';
import { ConversationOrderHandoff } from '../ai-native/ConversationOrderHandoff';
import { ConversationBusinessResults, type ConversationReceiptNavigation } from '../ai-native/ConversationBusinessResults';
import { ConversationTaskActivity } from '../ai-native/ConversationTaskActivity';
import { ConversationClosure } from '../ai-native/ConversationClosure';
import { ConversationClosedRoundRecovery } from '../ai-native/ConversationClosedRoundRecovery';
import { useConversationContextDraft } from '../ai-native/conversation-context-draft';
import { ConversationTaskRecovery } from '../ai-native/ConversationTaskRecovery';
import { ConversationTaskPlan, conversationPlanResultTarget } from '../ai-native/ConversationTaskPlan';
import { TaskCancellation } from "@rental-os/rental-legacy-ai-admin/source/ai-native/TaskCancellation";
import { TaskUsageObservation } from '../../task-center/TaskUsageObservation';
import { useAiManagementLocale } from "@rental-os/rental-legacy-ai-admin/source/ai-native/management-locale";
import { ConversationAdmissionSession } from '../ai-native/conversation-admission-session';
import { AgentRun } from './archive/agent-run/AgentRun';
import { nativeAgentRun, nativeResultModel, type NativeFrame } from './native-session';
import { TaskModelSummary } from './TaskModelSummary';
import { useOperator } from './OperatorContext';
import { taskCenterSnapshotKey } from '@rental-os/rental-legacy-ai-admin/source/ai-native/task-center-reader';

type WorkspaceView = 'results' | 'plan' | 'reviews' | 'activity';
type WorkspaceStage = { key: string; view: WorkspaceView; notice: [string, string]; action: [string, string] };
type WorkspaceSelection = { view: WorkspaceView; manual: boolean; stageKey?: string; resultKey?: string; pending?: WorkspaceStage };
type ResultTarget = { kind: 'current' | 'saved'; reference: SavedResult };
type ResultDestination = ResultTarget & { origin: Element | null; observationKey?: string };
type PlanResultReference = Parameters<NonNullable<AgentTaskPlanProps['resultNavigation']>['canOpen']>[0];

/** A plan reference only selects an original reader. It grants no result or
 * business authority, and the exact Task observation must still match. */
function planResultTarget(frame: NativeFrame | undefined, reference: PlanResultReference) {
  if (!frame || frame.taskRead) return null;
  const selected = conversationPlanResultTarget(frame.snapshot, frame.turn, reference);
  if (selected?.kind === 'model') {
    const target = taskResultTarget(frame, selected.reference.resultId);
    return target?.reference.runId === reference.runId ? selected : null;
  }
  return selected;
}

function taskResultTarget(frame: NativeFrame | undefined, resultId: string): ResultTarget | null {
  const taskId = frame?.turn?.task?.taskId;
  if (!frame || !taskId || frame.taskRead || frame.turn?.material !== 'retained') return null;
  const result = frame.result?.status === 'observed' ? frame.result.result : null;
  if (result?.taskId === taskId && result.resultId === resultId)
    return { kind: 'current', reference: { runId: result.runId, resultId } };
  const snapshot = frame.snapshot;
  if (snapshot?.taskId !== taskId || snapshot.sceneCode !== frame.turn.capabilityCode || snapshot.sceneVersion !== frame.turn.capabilityVersion) return null;
  const runs = [...new Set(snapshot.steps.filter(step => step.kind === 'model' && step.resultId === resultId).map(step => step.runId))];
  return runs.length === 1 ? { kind: 'saved', reference: { runId: runs[0], resultId } } : null;
}

function canEditGoalContext(frame: NativeFrame | undefined, hasOriginal: boolean | undefined) {
  return frame ? frame.readyForNext === true && !frame.taskRead && !frame.requestedAdmissionKey : !hasOriginal;
}

/** Snapshot categories only guide the pane. Original readers still verify the
 * plan, question, proposal and receipt; a waiting/completed status grants none. */
function taskWorkspaceStage(frame: NativeFrame | undefined): WorkspaceStage | null {
  if (!frame?.turn?.task || !frame.snapshot || frame.taskRead) return null;
  const snapshot = frame.snapshot;
  const runs = [...new Set(snapshot.steps.map(step => step.runId))].sort();
  const waiting = snapshot.status === 'waiting_input' || snapshot.status === 'waiting_confirmation';
  const confirmations = waiting ? snapshot.steps.filter(step => step.kind === 'confirmation'
    && (step.status === 'pending' || step.status === 'running'))
    .map(step => JSON.stringify([step.runId, step.stepId, step.revision])).sort() : [];
  const key = JSON.stringify([snapshot.taskId, snapshot.status, runs, confirmations]);
  if (frame.observation?.status === 'active' && frame.observation.currentTurn === null && !frame.readyForNext && !frame.requestedAdmissionKey)
    return { key: `${key}:${frame.observation.revision}`, view: 'activity',
      notice: ['可核对原关闭收据，再决定是否准备下一轮。', 'Verify the release receipt before preparing another turn.'],
      action: ['查看原轮次记录', 'Review the original turn'] };
  if (waiting && !frame.historical) return { key, view: 'reviews',
    notice: snapshot.status === 'waiting_input'
      ? ['任务等待补充，请核对原问题与当前材料。', 'The task is awaiting input. Check its original question and current material.']
      : ['任务等待确认，请核对原审批材料。', 'The task is awaiting confirmation. Check its original review material.'],
    action: ['查看待处理事项', 'Review pending work'] };
  if (snapshot.status === 'succeeded' || snapshot.status === 'partially_succeeded') return { key, view: 'results',
    notice: ['任务状态已更新，请核对当前成果与原收据。', 'The task status changed. Check its current results and original receipts.'],
    action: ['查看当前成果', 'View current results'] };
  if (snapshot.status === 'queued' || snapshot.status === 'running') return { key, view: 'plan',
    notice: ['任务正在推进，可查看原计划与步骤。', 'The task is progressing. Its original plan and steps are available to read.'],
    action: ['查看原计划', 'View original plan'] };
  if (snapshot.status === 'waiting_external') return { key, view: 'activity',
    notice: ['任务正在等待外部结果，可核对原任务记录。', 'The task is waiting for an external result. Check its original events.'],
    action: ['查看原记录', 'View original record'] };
  if (snapshot.status === 'cancel_requested') return { key, view: 'activity',
    notice: ['取消请求已登记，请核对原任务的实际进展。', 'Cancellation was requested. Check the original record for the actual outcome.'],
    action: ['查看原记录', 'View original record'] };
  return { key, view: 'activity', notice: ['任务状态已更新，请核对原任务记录。', 'The task status changed. Check its original record.'],
    action: ['查看原记录', 'View original record'] };
}

export function NativeOperatorWorkspace({ visible, tabbed = false }: { visible: boolean; tabbed?: boolean }) {
  const operator = useOperator(), { currentSessionEpoch } = useRentalAssistant();
  const frame = operator.active.native;
  const scope = JSON.stringify([operator.identity, currentSessionEpoch(), operator.capability.id]);
  // Only pane preferences/observed locators live here, never material or an
  // execution ledger. A new identity or permission epoch loses this map.
  const selections = useMemo(() => new Map<string, WorkspaceSelection>(), [scope]);
  const binding = JSON.stringify([scope, operator.activeId, frame?.conversationId,
    frame?.turn?.admissionKey, frame?.turn?.turnId, frame?.turn?.task?.taskId,
    frame?.turn?.original, frame?.turn?.requestHash, frame?.turn?.material]);
  return <NativeOperatorWorkspaceContent key={binding} binding={binding} selections={selections} visible={visible} tabbed={tabbed} />;
}

function NativeOperatorWorkspaceContent({ binding, selections, visible, tabbed }: {
  binding: string; selections: Map<string, WorkspaceSelection>; visible: boolean; tabbed: boolean;
}) {
  const operator = useOperator(), navigate = useNavigate(), frame = operator.active.native;
  const { locale, t } = useAiManagementLocale();
  const label = (chinese: string, english: string) => locale === 'en-US' ? english : t(chinese);
  const [answer, setAnswer] = useState<QuoteAnswerReference | null>(null), [quote, setQuote] = useState<ConfirmedQuoteSource | null>(null);
  const [selection, setSelection] = useState<WorkspaceSelection>(() => selections.get(binding) ?? { view: 'results', manual: false });
  const [inspectResult, setInspectResult] = useState<ResultDestination | null>(null);
  const [receiptDestination, setReceiptDestination] = useState<(ConversationReceiptNavigation & { observationKey: string }) | null>(null);
  const record = useRef<ConversationModelRecordHandle>(null), viewIntent = useRef(0);
  const { view } = selection;
  const shown = (section: WorkspaceView) => !tabbed || view === section;
  const observationKey = frame?.snapshot ? taskCenterSnapshotKey(frame.snapshot) : '';
  const lifetime = useMemo(() => ({ mounted: false }), [binding]);
  useLayoutEffect(() => { lifetime.mounted = true; return () => { lifetime.mounted = false; }; }, [lifetime]);
  const live = useRef({ binding, activeId: operator.activeId, running: operator.active.running, hasOriginal: operator.active.hasOriginal, visible, view, frame, observationKey });
  live.current = { binding, activeId: operator.activeId, running: operator.active.running, hasOriginal: operator.active.hasOriginal, visible, view, frame, observationKey };
  // Keep editor state mounted while hidden, but give its commands no visible
  // authority. In-flight unknown operations remain owned by original journals.
  const ownsPane = () => lifetime.mounted && live.current.binding === binding && live.current.activeId === operator.activeId && operator.current();
  const retained = () => ownsPane() && !!live.current.frame;
  const current = () => retained() && live.current.visible && !live.current.frame?.taskRead;
  const visiblePane = (section: WorkspaceView) => current() && live.current.visible && (!tabbed || live.current.view === section);
  const goalContextCurrent = () => ownsPane() && !live.current.running && canEditGoalContext(live.current.frame, live.current.hasOriginal);
  const editingGoal = () => goalContextCurrent() && live.current.visible && (!tabbed || live.current.view === 'results');
  const goalFields = canEditGoalContext(frame, operator.active.hasOriginal);
  const contextDraft = useConversationContextDraft(frame, goalContextCurrent, editingGoal);
  const chooseView = (next: WorkspaceView) => {
    if (!lifetime.mounted || !operator.current() || !visible) return;
    viewIntent.current++;
    setReceiptDestination(null);
    if (next !== 'results') setInspectResult(null);
    setSelection(previous => ({ ...previous, view: next, manual: true,
      pending: previous.pending?.view === next ? undefined : previous.pending }));
  };
  useLayoutEffect(() => {
    if (!visible) { viewIntent.current++; setInspectResult(null); setReceiptDestination(null); }
  }, [visible]);
  const openResult = async (resultId: string, origin: Element | null, source: 'activity' | 'plan', sourceCurrent = () => true) => {
    if (!visiblePane(source) || !sourceCurrent()) throw Error('AI_SCOPE_CHANGED');
    const target = taskResultTarget(live.current.frame, resultId);
    if (!target) throw Error('AI_RESOURCE_UNAVAILABLE');
    const observation = source === 'plan' ? { observationKey: live.current.observationKey } : {};
    if (target.kind === 'current') {
      chooseView('results'); setInspectResult({ ...target, ...observation, origin }); return;
    }
    const reader = record.current;
    if (!reader) throw Error('AI_RESOURCE_UNAVAILABLE');
    const intent = ++viewIntent.current, basis = live.current.observationKey;
    const reading = () => intent === viewIntent.current && visiblePane(source) && sourceCurrent();
    await reader.readResult(target.reference, reading);
    if (!reading()) throw Error('AI_SCOPE_CHANGED');
    const latest = taskResultTarget(live.current.frame, resultId);
    if (live.current.observationKey !== basis || latest?.kind !== 'saved' || latest.reference.runId !== target.reference.runId)
      throw Error('AI_REVISION_CONFLICT');
    chooseView('results');
    if (origin && origin.ownerDocument.activeElement === origin) setInspectResult({ ...target, ...observation, origin });
  };
  const openActivityResult = (resultId: string) => openResult(resultId, document.activeElement, 'activity');
  const planNavigation: NonNullable<AgentTaskPlanProps['resultNavigation']> = {
    canOpen: reference => visiblePane('plan') && Boolean(planResultTarget(live.current.frame, reference)),
    open: async (reference, origin, sourceCurrent) => {
      if (!visiblePane('plan') || !sourceCurrent()) throw Error('AI_SCOPE_CHANGED');
      const target = planResultTarget(live.current.frame, reference);
      if (!target) throw Error('AI_REVISION_CONFLICT');
      if (target.kind === 'model') {
        await openResult(target.reference.resultId, origin, 'plan', () => sourceCurrent()
          && planResultTarget(live.current.frame, reference)?.kind === 'model');
      } else {
        if (!origin?.isConnected) throw Error('AI_SCOPE_CHANGED');
        chooseView('results');
        setReceiptDestination({ taskId: reference.task.taskId, ...target.step, origin, observationKey: live.current.observationKey });
      }
    },
  };
  const preserveInteraction = () => {
    if (!current()) return;
    viewIntent.current++;
    if (live.current.view === 'results') { setInspectResult(null); setReceiptDestination(null); }
    setSelection(previous => previous.manual ? previous : { ...previous, manual: true });
  };
  useEffect(() => { selections.set(binding, selection); }, [binding, selections, selection]);
  const stage = taskWorkspaceStage(frame);
  const resultKey = frame?.result?.status === 'observed' && frame.result.result.status === 'available'
    ? JSON.stringify([frame.result.result.runId, frame.result.result.resultId]) : undefined;
  useEffect(() => {
    if (!tabbed || !retained() || !stage) return;
    setSelection(previous => {
      const newResult = resultKey && resultKey !== previous.resultKey;
      if (stage.key === previous.stageKey && !newResult) return previous;
      const next: WorkspaceStage = newResult && (stage.view === 'plan' || frame?.snapshot?.status === 'waiting_external')
        ? { key: resultKey, view: 'results', notice: ['原成果已有更新，可查看当前材料。', 'The original result has changed. Review its current material.'],
          action: ['查看当前成果', 'View current results'] } : stage;
      const follow = visible && !previous.manual;
      return { ...previous, stageKey: stage.key, resultKey: resultKey ?? previous.resultKey,
        view: follow ? next.view : previous.view, pending: follow || visible && previous.view === next.view ? undefined : next };
    });
  }, [tabbed, stage?.key, resultKey, visible]);
  const deny = () => { if (!retained()) return; contextDraft.forget(); setAnswer(null); setQuote(null); selections.clear(); operator.retract(); };
  const admissionChanged = () => { if (retained() && frame) operator.withholdOriginalMaterial(frame); };
  const allowed = operator.current();
  useEffect(() => { if (!allowed) selections.clear(); }, [allowed, selections]);
  if (!allowed) return null;
  return <>
    {tabbed && <Tabs activeKey={view} onChange={key => chooseView(key as WorkspaceView)} items={[
      { key: 'results', label: label('成果', 'Results') }, { key: 'plan', label: label('计划', 'Plan') },
      { key: 'reviews', label: label('审批', 'Reviews') }, { key: 'activity', label: label('记录', 'Activity') },
    ]} />}
    {tabbed && selection.pending && !frame?.taskRead && <div className="panel-toolbar">
      <p role="status">{label(...selection.pending.notice)}</p>
      <Button onClick={() => chooseView(selection.pending!.view)}>{label(...selection.pending.action)}</Button>
    </div>}
    <div className="operator-work-body" onPointerDownCapture={preserveInteraction} onKeyDownCapture={preserveInteraction} onFocusCapture={preserveInteraction}>
    <ContentTransition value={`${binding}${tabbed ? `:${view}` : ''}`}>
      <div hidden={!shown('results')} inert={!shown('results')}>
      {(frame?.contextTurns ?? 0) >= 7 && <div className="operator-artifact">
        <p role="status">{(frame!.contextTurns! > 8)
          ? label('已达到本对话的历史上限。可继续查看原结果，或新开对话处理下一个目标。', 'This conversation reached its history limit. Review the original result or start a new goal.')
          : label('单轮最多参考 8 个前序轮次。建议缩小本次目标，或新开对话。', 'Each request can use up to 8 previous turns. Narrow the goal or start a new conversation.')}</p>
        <Button onClick={() => operator.createConversation()}>{label('开始独立新目标', 'Start a new goal')}</Button>
      </div>}
      {operator.capability.nativeScene === 'order_explanation' && goalFields && <div className="operator-artifact">
        {tabbed && visible && shown('results') && !operator.active.running && <ConversationOrderPicker
          value={operator.orderId} current={editingGoal} onSelect={contextDraft.setOrderId} queryDraft={operator.orderSearchDraft} />}
        <label>{label('订单编号', 'Order ID')}<Input value={operator.orderId} maxLength={191} disabled={operator.active.running}
          onChange={event => contextDraft.setOrderId(event.currentTarget.value)} placeholder={label('填写原订单编号', 'Enter the original order ID')} /></label>
        <label>{label('本次订单问题', 'Order question')}<Select value={operator.orderQuestion || undefined} disabled={operator.active.running} placeholder={label('明确选择本次问题', 'Choose a question')}
          options={[{ value: 'status', label: label('订单状态', 'Order status') }, { value: 'fees', label: label('费用', 'Charges') }, { value: 'payments', label: label('支付与退款', 'Payments and refunds') }, { value: 'next_steps', label: label('下一步', 'Next steps') }]}
          onChange={contextDraft.setOrderQuestion} /></label>
        <p className="operator-caption">{label('发送时按当前权限读取这笔订单的所选问题。', 'Sending reads the selected information for this order using your current permissions.')}</p>
      </div>}
      {operator.capability.nativeScene === 'opening_diagnosis' && goalFields && <div className="operator-artifact">
        <label>{label('本次检查分区', 'Sections to check')}<Select mode="multiple" value={operator.openingSections} disabled={operator.active.running} onChange={contextDraft.setOpeningSections}
          options={[
            ['workspace_profile', '空间资料'], ['accounts_roles', '账号与角色'], ['fulfillment_network', '履约网络'],
            ['business_rule', '营业规则'], ['business_calendar', '营业日历'], ['item_groups', '商品组'],
            ['pricing_groups_rates', '计价组与费率'], ['price_version', '价格版本'], ['membership_base', '会员基础'],
          ].map(([value, name]) => ({ value, label: label(name, value.replaceAll('_', ' ')) }))} /></label>
        <p className="operator-caption">{label('在原配置页面确认保存或发布。', 'Confirm changes on the original settings page.')}</p>
      </div>}
      {!operator.capability.nativeScene && <div className="operator-work-empty"><h2>{label('此能力请在业务页面办理', 'Use the business page for this capability')}</h2>
        <Button onClick={() => navigate(operator.capability.route)}>{label('打开原业务页面', 'Open business page')}</Button></div>}
      {!frame && operator.active.hasOriginal && <div className="operator-artifact"><ActionButton variant="secondary" label={label('核对原请求', 'Check original request')} onAction={() => operator.readOriginal()} /></div>}
      {!frame && operator.capability.nativeScene && <div className="operator-work-empty"><h2>{label('发送后在此查看任务结果', 'Send a request to see the task result here')}</h2></div>}
      </div>
      {frame && <div className="operator-artifact">
        {frame.snapshot && !frame.taskRead && <div className="panel-toolbar">
          <p role="status">{label('任务状态', 'Task status')} · {label(...taskLabels[frame.snapshot.status])}</p>
          <ActionButton variant="secondary" label={operator.taskObservation.status === 'watching'
            ? label('停止刷新状态', 'Stop refreshing status') : label('自动刷新状态', 'Refresh status automatically')}
            successLabel={label('状态刷新设置已更新', 'Status refresh settings updated')}
            onAction={async () => { if (!operator.current()) throw Error('AI_SCOPE_CHANGED');
              if (operator.taskObservation.status === 'watching') operator.taskObservation.pause(); else operator.taskObservation.resume(); }} />
        </div>}
        {frame.taskRead && <div>
          <p role="status">{label('任务状态当前无法核实，旧材料已撤下，请重新读取原对话。', 'The task could not be verified. Read its original conversation to restore current material.')}</p>
          <ActionButton variant="secondary" label={label('核对原对话', 'Check original conversation')}
            disabled={operator.active.running} onAction={() => operator.readOriginal()} />
        </div>}
        {operator.taskObservation.status === 'limit' && <p className="operator-caption" role="status">
          {label('本次自动更新已停止，可重新读取任务状态。', 'This automatic update has stopped. You can read the task status again.')}</p>}
        {shown('results') && frame.result?.status === 'observed' && <TaskModelSummary result={frame.result.result} />}
        {frame.phase === 'unknown' && <p role="status">{label('原结果待核对', 'Original result awaiting verification')}</p>}
        {shown('activity') && frame.snapshot && <div className="operator-run-host"><AgentRun task={label('执行记录', 'Execution record')}
          model={{ name: nativeResultModel(frame, label).name, mark: <></> }}
          statusText={label(...taskLabels[frame.snapshot.status])}
          run={nativeAgentRun(frame.snapshot, label)} autoPlay={false} activityOnly /></div>}
        {frame.historical && !frame.readyForNext && <p>{label('后续事项请通过原任务和业务页面办理。', 'Continue on the original task or business page.')}</p>}
        <div hidden={!shown('plan')} inert={!shown('plan')}>
        {frame.turn && <ConversationTaskPlan identity={operator.identity}
          conversationId={frame.conversationId} turn={frame.turn} taskSnapshot={frame.snapshot}
          current={() => visiblePane('plan')}
          onAccessDenied={deny} onAdmissionChanged={admissionChanged}
          resultNavigation={planNavigation} autoRead={visible && !operator.active.running && shown('plan')} />}
        </div>
        {frame.turn && <div hidden={!!frame.taskRead} inert={!!frame.taskRead}>
          <div hidden={tabbed && view !== 'results' && view !== 'reviews'} inert={tabbed && view !== 'results' && view !== 'reviews'}>
          <ConversationResult key={binding} identity={operator.identity} conversationId={frame.conversationId} turn={frame.turn}
            current={retained} embedded autoRead={visible && !frame.taskRead && !operator.active.running}
            presentationVisible={visible && !frame.taskRead && (!tabbed || view === 'results' || view === 'reviews')}
            taskSnapshot={frame.snapshot} readOnly={frame.historical} onAccessDenied={deny} onAdmissionChanged={admissionChanged}
            inspectResult={inspectResult?.kind === 'current' && (!inspectResult.observationKey || inspectResult.observationKey === observationKey)
              ? inspectResult : undefined}
            view={tabbed ? view === 'reviews' ? 'reviews' : 'results' : undefined} onReviewRequested={tabbed ? () => chooseView('reviews') : undefined}
            onResultChange={operator.resultChanged} onAnswerReceipt={frame.scene === 'quote_clarification' && !frame.historical ? setAnswer : undefined} />
          </div>
          {tabbed && frame.snapshot && <ConversationModelRecord ref={record} identity={operator.identity} conversationId={frame.conversationId}
            turn={frame.turn} snapshot={frame.snapshot} currentResult={frame.result?.status === 'observed' ? frame.result.result : undefined}
            focusResult={inspectResult?.kind === 'saved' && (!inspectResult.observationKey || inspectResult.observationKey === observationKey)
              ? inspectResult : undefined}
            visible={visible && !frame.taskRead && (shown('results') || shown('activity') || shown('plan'))}
            presentationVisible={shown('results') || shown('activity')}
            current={() => visiblePane('results') || visiblePane('activity') || visiblePane('plan')}
            onAccessDenied={deny} onAdmissionChanged={admissionChanged} />}
          <div hidden={!shown('results')} inert={!shown('results')}>
          {frame.snapshot && <ConversationOriginalFiles identity={operator.identity}
            conversationId={frame.conversationId} turn={frame.turn} observationKey={observationKey}
            visible={visible && !frame.taskRead && !operator.readingOriginal && shown('results')}
            current={() => visiblePane('results') && live.current.frame === frame}
            onAccessDenied={deny} onAdmissionChanged={() => { if (retained()) operator.withholdOriginalMaterial(frame); }} />}
          {(tabbed || frame.scene === 'quote_clarification') && frame.turn.task && <ConversationBusinessResults
            key={binding} identity={operator.identity} conversationId={frame.conversationId}
            turn={frame.turn} revision={frame.snapshot?.revision} observationKey={observationKey} current={() => visiblePane('results')}
            onAccessDenied={deny} onAdmissionChanged={admissionChanged}
            receiptNavigation={receiptDestination?.observationKey === observationKey ? receiptDestination : null}
            autoRead={visible && !operator.active.running && shown('results')
              && frame.snapshot?.steps.some(step => step.kind === 'confirmation')} />}
          {frame.scene === 'order_explanation' && !frame.historical && observationKey && <ConversationOrderHandoff
            identity={operator.identity} conversationId={frame.conversationId} turn={frame.turn} observationKey={observationKey}
            current={() => visiblePane('results') && live.current.observationKey === observationKey && !live.current.frame?.historical} />}
          {tabbed && <ConversationResultHistory identity={operator.identity} conversationId={frame.conversationId}
            capabilityCode={frame.scene} selectedAdmission={frame.turn.admissionKey}
            visible={visible && !frame.taskRead && shown('results')} current={() => visiblePane('results')}
            onAccessDenied={deny} onOriginalUnavailable={admissionChanged} />}
          </div>
          <div hidden={!shown('reviews')} inert={!shown('reviews')}>
          {frame.scene === 'quote_clarification' && !frame.historical && <>
            <ConversationQuoteConfirmation identity={operator.identity} conversationId={frame.conversationId} turn={frame.turn}
              answer={answer} current={() => visiblePane('reviews')} onAccessDenied={deny} onQuoteSource={setQuote} />
            {frame.turn.quoteDeliverable !== 'saved_quote' && <ConversationQuoteSelection identity={operator.identity}
              conversationId={frame.conversationId} turn={frame.turn} source={quote} answer={answer} current={() => visiblePane('reviews')} onAccessDenied={deny} />}
            {frame.turn.quoteDeliverable === 'saved_quote' && <p className="operator-caption">
              {label('本次目标只保存报价方案。需要创建订单时，请提出新的目标并按原审批办理。',
                'This goal saves a quote. Start a new goal and use the original approval flow to create an order.')}</p>}
          </>}
          </div>
        </div>}
        {tabbed && shown('reviews') && <p>{label('补充、批准与执行沿原任务核权；历史记录不授予新执行。', 'Input, approval and execution retain original task authority; history does not grant a new execution.')}</p>}
        <div hidden={!shown('activity')} inert={!shown('activity')}>
          {frame.result?.status === 'observed' && <TaskModelSummary result={frame.result.result} details />}
          {tabbed && <dl className="agent-original-record">
            <div><dt>{label('原会话', 'Original conversation')}</dt><dd>{frame.conversationId}</dd></div>
            {frame.turn?.task && <div><dt>{label('原任务', 'Original task')}</dt><dd>{frame.turn.task.taskId}</dd></div>}
            {frame.turn && <div><dt>{label('原请求', 'Original request')}</dt><dd>{frame.turn.originalRequestKey}</dd></div>}
            {frame.observation && <div><dt>{label('会话修订', 'Conversation revision')}</dt><dd>{frame.observation.revision}</dd></div>}
          </dl>}
          {tabbed && visible && <ActionButton variant="secondary" label={label('核对原对话', 'Check original conversation')}
            disabled={operator.active.running} onAction={() => operator.readOriginal()} />}
          {tabbed && frame.turn?.task && frame.snapshot && <ConversationTaskActivity
            identity={operator.identity} conversationId={frame.conversationId} turn={frame.turn} snapshot={frame.snapshot}
            visible={visible && !frame.taskRead && shown('activity')}
            current={() => visiblePane('activity')} onAccessDenied={deny} describeTaskStatus={status => label(...taskLabels[status])}
            canOpenResult={resultId => taskResultTarget(frame, resultId) !== null} onOpenResult={openActivityResult} />}
          {!frame.taskRead && !frame.historical && frame.turn?.task && <TaskCancellation key={frame.turn.task.taskId} taskId={frame.turn.task.taskId} identity={operator.identity} current={() => visiblePane('activity')} onAccessDenied={deny} />}
          {visible && !frame.taskRead && shown('activity') && frame.turn?.task && <ConversationTaskRecovery
            identity={operator.identity} conversationId={frame.conversationId} turn={frame.turn} snapshot={frame.snapshot}
            readOnly={frame.historical} current={() => visiblePane('activity')} onAccessDenied={deny} />}
          {!frame.taskRead && <NativeRoundClosure key={binding} frame={frame} showRecovery={visible && shown('activity')}
            current={() => visiblePane('activity')} onAccessDenied={deny} onPrepared={() => chooseView('results')} />}
          {tabbed && visible && shown('activity') && !frame.taskRead && frame.turn?.task && <TaskUsageObservation key={frame.turn.task.taskId}
            taskId={frame.turn.task.taskId} current={() => visiblePane('activity')} onAccessDenied={deny} />}
        </div>
      </div>}
      {tabbed && !frame && view !== 'results' && <p className="operator-caption">{label('当前没有已连接的原任务，请先提出目标或核对原对话。', 'No original task is connected. Submit a goal or check its original conversation first.')}</p>}
    </ContentTransition>
    </div>
    <footer className="operator-work-footer"><p className="operator-caption" role="status">{operator.notice}</p></footer>
  </>;
}

const taskLabels: Record<NonNullable<NativeFrame['snapshot']>['status'], [string, string]> = {
  queued: ['排队中', 'Queued'], running: ['执行中', 'Running'], waiting_input: ['等待补充', 'Awaiting input'],
  waiting_confirmation: ['等待确认', 'Awaiting confirmation'], waiting_external: ['等待外部结果', 'Awaiting external result'],
  cancel_requested: ['已请求取消', 'Cancellation requested'], succeeded: ['已完成', 'Completed'],
  partially_succeeded: ['部分成功', 'Partly completed'], failed: ['失败', 'Failed'], cancelled: ['已取消', 'Cancelled'],
};

function NativeRoundClosure({ frame, showRecovery, current, onAccessDenied, onPrepared }: {
  frame: NativeFrame; showRecovery: boolean; current(): boolean; onAccessDenied(): void; onPrepared(): void;
}) {
  const { aiConversationsApi } = useRentalAssistant();

  const operator = useOperator();
  const chatId = operator.activeId;
  const admission = useMemo(() => {
    let storage: Storage | undefined; try { storage = sessionStorage; } catch { /* cannot rotate without original journals */ }
    return new ConversationAdmissionSession(frame.conversationId, aiConversationsApi, current, storage,
      `ai-conversation-admission:${operator.identity}:${frame.conversationId}`);
  }, [operator.identity, frame.conversationId, frame.turn?.admissionKey]);
  useEffect(() => { admission.activate(); return () => admission.dispose(); }, [admission]);
  let storageReadable = false, closurePending = false;
  try {
    closurePending = sessionStorage.getItem(`ai-conversation-closure:${operator.identity}:${frame.conversationId}`) !== null;
    storageReadable = true;
  }
  catch { /* unreadable storage does not expose a closing action */ }
  if (storageReadable && !closurePending && !frame.readyForNext && !operator.active.running && frame.turn?.task
    && frame.observation?.status === 'active' && frame.observation.currentTurn === null) {
    return showRecovery ? <ConversationClosedRoundRecovery conversationId={frame.conversationId} turn={frame.turn}
      revision={frame.observation.revision} current={current} onAccessDenied={onAccessDenied} onRecovered={async (proof, signal) => {
        if (!current() || signal.aborted || operator.native.locatorsSnapshot().some(item => item.pending)) throw Error('AI_RESULT_UNKNOWN');
        await operator.native.nextRound(chatId, proof, signal);
        if (current() && !signal.aborted) onPrepared();
      }} /> : null;
  }
  // A task deep link may select an older turn of the same conversation. Its
  // work area must not expose closure/rotation for another turn's journal.
  if (frame.requestedAdmissionKey && frame.observation?.currentTurn?.admissionKey !== frame.requestedAdmissionKey
    && frame.observation?.closedTurn?.admissionKey !== frame.requestedAdmissionKey) return null;
  if (frame.historical && !closurePending) return null;
  return <ConversationClosure identity={operator.identity} conversationId={frame.conversationId} observation={frame.observation ?? null}
    current={current} canClose={admission.canClose(frame.observation ?? null)} beforeClose={observation => admission.assertClosure(observation)}
    onChanged={() => operator.readOriginal()} onRotate={async (proof, acknowledge) => {
      if (!frame.turn || proof.turnId !== frame.turn.turnId || proof.originalInputRef !== frame.turn.original.inputRef)
        throw Error('AI_ORIGINAL_LOCATOR_CHANGED');
      await admission.rotate(aiConversationsApi, proof.operationKey, proof, acknowledge);
      if (!current()) throw Error('AI_SCOPE_CHANGED');
      await operator.native.nextRound(chatId, proof, new AbortController().signal);
    }} />;
}
