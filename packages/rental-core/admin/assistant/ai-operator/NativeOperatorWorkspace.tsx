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
import { ConversationResult, type ConversationResultHandle, type ConversationResultNavigation, type ConversationReviewNavigation } from '../ai-native/ConversationResult';
import { ConversationResultHistory } from '../ai-native/ConversationResultHistory';
import { ConversationOriginalFiles } from '../ai-native/ConversationOriginalFiles';
import { ConversationModelRecord, type ConversationModelRecordHandle, type RecoveryModelResult, type SavedResult } from '../ai-native/ConversationModelRecord';
import { ConversationQuoteConfirmation } from '../ai-native/ConversationQuoteConfirmation';
import { ConversationQuoteSelection } from '../ai-native/ConversationQuoteSelection';
import type { QuoteAnswerReference, ConfirmedQuoteSource } from '../ai-native/conversation-quote-confirmation-session';
import { ConversationOrderHandoff } from '../ai-native/ConversationOrderHandoff';
import { ConversationBusinessResults, type ConversationReceiptNavigation } from '../ai-native/ConversationBusinessResults';
import { ConversationTaskActivity, type ActivityReceiptStep } from '../ai-native/ConversationTaskActivity';
import { ConversationTaskHandoff } from '../ai-native/ConversationTaskHandoff';
import { ConversationClosure } from '../ai-native/ConversationClosure';
import { ConversationClosedRoundRecovery } from '../ai-native/ConversationClosedRoundRecovery';
import { useConversationContextDraft } from '../ai-native/conversation-context-draft';
import { withdrawReviewDrafts } from '../ai-native/review-draft-lifetime';
import { ConversationTaskRecovery, type ConversationRecoveryResultNavigation } from '../ai-native/ConversationTaskRecovery';
import { ConversationTaskPlan, conversationPlanResultTarget } from '../ai-native/ConversationTaskPlan';
import { TaskCancellation } from "@rental-os/rental-legacy-ai-admin/source/ai-native/TaskCancellation";
import { TaskUsageObservation } from '../../task-center/TaskUsageObservation';
import { useAiManagementLocale } from "@rental-os/rental-legacy-ai-admin/source/ai-native/management-locale";
import { ConversationAdmissionSession } from '../ai-native/conversation-admission-session';
import { AgentRun } from './archive/agent-run/AgentRun';
import { nativeAgentRun, nativeClosedTurn, nativeResultModel, nativeResultText, type NativeFrame } from './native-session';
import { TaskModelSummary } from './TaskModelSummary';
import { useOperator } from './OperatorContext';
import { taskCenterSnapshotKey, taskCenterSnapshotTerminal } from '@rental-os/rental-legacy-ai-admin/source/ai-native/task-center-reader';

type WorkspaceView = 'results' | 'plan' | 'reviews' | 'activity';
type WorkspaceStage = { key: string; view: WorkspaceView; notice: [string, string]; action: [string, string];
  review?: ConversationReviewNavigation['section'] };
type WorkspaceSelection = { view: WorkspaceView; manual: boolean; stageKey?: string; resultKey?: string;
  registered?: ReadonlySet<string>; pending?: WorkspaceStage };
type ResultTarget = { kind: 'current' | 'saved'; reference: SavedResult };
type ActivityResultDestination = ResultTarget & { origin: Element | null; observationKey?: string };
type PlanResultReference = Parameters<NonNullable<AgentTaskPlanProps['resultNavigation']>['canOpen']>[0];
export type NativeGoalContextNavigation = { owner: ReturnType<typeof useOperator>['draftFileLocation']; origin: Element; opening: boolean };
export type NativeTaskStageNavigation = NativeGoalContextNavigation & {
  conversationId: string; admissionKey: string; turnId: string; taskId: string; runId: string;
  observationKey: string; stageKey: string;
};
export type NativeTurnFilesNavigation = Omit<NativeTaskStageNavigation, 'stageKey'> & {
  originalInputRef: string; requestHash: string;
};

/** A new registered locator can guide the pane before a readable result
 * arrives. The original result/receipt surfaces still verify the content. */
function registeredResultKeys(snapshot: NativeFrame['snapshot']): string[] {
  return snapshot?.steps.flatMap(step => {
    if (step.kind === 'model' && step.resultId) return [JSON.stringify([step.kind, step.runId, step.stepId, step.resultId])];
    if (step.kind === 'confirmation' && step.status !== 'pending' && step.status !== 'running')
      return [JSON.stringify([step.kind, step.runId, step.stepId, step.status])];
    return [];
  }) ?? [];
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

function receiptTaskId(frame: NativeFrame | undefined, reference: ActivityReceiptStep): string | undefined {
  const turn = frame?.turn, taskId = turn?.task?.taskId, snapshot = frame?.snapshot;
  if (!frame || !turn || !taskId || !snapshot || frame.taskRead || snapshot.taskId !== taskId
    || snapshot.sceneCode !== turn.capabilityCode || snapshot.sceneVersion !== turn.capabilityVersion) return;
  const matches = snapshot.steps.filter(step => step.kind === 'confirmation' && step.runId === reference.runId
    && step.stepId === reference.stepId && step.revision === reference.stepRevision
    && step.status !== 'pending' && step.status !== 'running');
  if (matches.length === 1) return taskId;
}

/** The shared plan owns no business routing. Bind its exact registration to
 * this admitted Task before selecting an existing original-result reader. */
function planResultTarget(frame: NativeFrame | undefined, reference: PlanResultReference):
  { kind: 'model'; resultId: string } | { kind: 'receipt'; step: ActivityReceiptStep } | null {
  if (!frame || frame.taskRead) return null;
  const selected = conversationPlanResultTarget(frame.snapshot, frame.turn, reference);
  if (selected?.kind === 'model') {
    const target = taskResultTarget(frame, selected.reference.resultId);
    return target?.reference.runId === reference.runId ? { kind: 'model', resultId: selected.reference.resultId } : null;
  }
  return selected;
}

function canEditGoalContext(frame: NativeFrame | undefined, hasOriginal: boolean | undefined) {
  return frame ? frame.readyForNext === true && !frame.taskRead && !frame.requestedAdmissionKey : !hasOriginal;
}

/** Snapshot categories only guide the pane. Original readers still verify the
 * plan, question, proposal and receipt; a waiting/completed status grants none. */
export function taskWorkspaceStage(frame: NativeFrame | undefined): WorkspaceStage | null {
  const closed = nativeClosedTurn(frame);
  if (frame && closed && !frame.taskRead && !frame.readyForNext)
    return { key: JSON.stringify([closed.admissionKey, closed.operationKey, frame.observation?.revision]), view: 'activity',
      notice: ['可核对原关闭收据，再决定是否准备下一轮。', 'Verify the closure receipt before preparing another turn.'],
      action: ['查看原轮次记录', 'Review the original turn'] };
  if (!frame?.turn?.task || !frame.snapshot || frame.taskRead) return null;
  const snapshot = frame.snapshot;
  if (snapshot.taskId !== frame.turn.task.taskId || snapshot.sceneCode !== frame.turn.capabilityCode
    || snapshot.sceneVersion !== frame.turn.capabilityVersion) return null;
  const runs = [...new Set(snapshot.steps.map(step => step.runId))].sort();
  const waiting = snapshot.status === 'waiting_input' || snapshot.status === 'waiting_confirmation';
  const confirmations = waiting ? snapshot.steps.filter(step => step.kind === 'confirmation'
    && (step.status === 'pending' || step.status === 'running'))
    .map(step => JSON.stringify([step.runId, step.stepId, step.revision])).sort() : [];
  const key = JSON.stringify([snapshot.taskId, snapshot.status, runs, confirmations]);
  if (waiting && !frame.historical) return { key, view: 'reviews', review: snapshot.status === 'waiting_input' ? 'input' : 'approval',
    notice: snapshot.status === 'waiting_input'
      ? ['任务等待补充，请核对原问题与当前材料。', 'The task is awaiting input. Check its original question and current material.']
      : ['任务等待确认，请核对原审批材料。', 'The task is awaiting confirmation. Check its original review material.'],
    action: snapshot.status === 'waiting_input' ? ['查看原问题', 'Review the original question'] : ['查看原审批', 'Review the original approval'] };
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
  if (snapshot.status === 'failed' && snapshot.steps.some(step => step.kind === 'model' && (step.status === 'failed' || step.status === 'unknown')))
    return { key: `${key}:model`, view: 'activity',
      notice: ['原任务已登记失败或待核对的模型步骤，可读取原调用诊断。', 'The original task has a failed or uncertain model step. Check its recorded diagnostics.'],
      action: ['查看模型调用记录', 'View model call record'] };
  return { key, view: 'activity', notice: ['任务状态已更新，请核对原任务记录。', 'The task status changed. Check its original record.'],
    action: ['查看原记录', 'View original record'] };
}

type WorkspaceProps = { visible: boolean; tabbed?: boolean; onAttention?(view: WorkspaceView | null): void;
  resultNavigation?: ConversationResultNavigation | null; goalNavigation?: NativeGoalContextNavigation | null;
  onGoalNavigationHandled?(navigation: NativeGoalContextNavigation): void;
  filesNavigation?: NativeTurnFilesNavigation | null; onFilesNavigationHandled?(navigation: NativeTurnFilesNavigation): void;
  stageNavigation?: NativeTaskStageNavigation | null; onStageNavigationHandled?(navigation: NativeTaskStageNavigation): void };

export function NativeOperatorWorkspace({ visible, tabbed = false, onAttention, resultNavigation, goalNavigation, onGoalNavigationHandled,
  stageNavigation, onStageNavigationHandled, filesNavigation, onFilesNavigationHandled }: WorkspaceProps) {
  const operator = useOperator(), { currentSessionEpoch } = useRentalAssistant();
  const frame = operator.active.native;
  const scope = JSON.stringify([operator.identity, currentSessionEpoch(), operator.capability.id]);
  // Only pane preferences/observed locators live here, never material or an
  // execution ledger. A new identity or permission epoch loses this map.
  const selections = useMemo(() => new Map<string, WorkspaceSelection>(), [scope]);
  const binding = JSON.stringify([scope, operator.activeId, frame?.conversationId,
    frame?.turn?.admissionKey, frame?.turn?.turnId, frame?.turn?.task?.taskId,
    frame?.turn?.original, frame?.turn?.requestHash, frame?.turn?.material]);
  return <NativeOperatorWorkspaceContent key={binding} binding={binding} selections={selections} visible={visible} tabbed={tabbed}
    onAttention={onAttention} resultNavigation={resultNavigation} goalNavigation={goalNavigation} onGoalNavigationHandled={onGoalNavigationHandled}
    stageNavigation={stageNavigation} onStageNavigationHandled={onStageNavigationHandled}
    filesNavigation={filesNavigation} onFilesNavigationHandled={onFilesNavigationHandled} />;
}

function NativeOperatorWorkspaceContent({ binding, selections, visible, tabbed, onAttention, resultNavigation, goalNavigation, onGoalNavigationHandled,
  stageNavigation, onStageNavigationHandled, filesNavigation, onFilesNavigationHandled }: WorkspaceProps & {
  binding: string; selections: Map<string, WorkspaceSelection>;
}) {
  const operator = useOperator(), navigate = useNavigate(), frame = operator.active.native;
  const { currentSessionSignal, aiConversationOriginalFilesApi } = useRentalAssistant();
  const { locale, t } = useAiManagementLocale();
  const label = (chinese: string, english: string) => locale === 'en-US' ? english : t(chinese);
  const [answer, setAnswer] = useState<QuoteAnswerReference | null>(null), [quote, setQuote] = useState<ConfirmedQuoteSource | null>(null);
  const [selection, setSelection] = useState<WorkspaceSelection>(() => selections.get(binding) ?? { view: 'results', manual: false });
  const [inspectResult, setInspectResult] = useState<ActivityResultDestination | null>(null);
  const [resultDestination, setResultDestination] = useState<ConversationResultNavigation | null>(null);
  const [reviewDestination, setReviewDestination] = useState<ConversationReviewNavigation | null>(null);
  const [receiptDestination, setReceiptDestination] = useState<(ConversationReceiptNavigation & { observationKey?: string }) | null>(null);
  const handledNavigation = useRef<ConversationResultNavigation | null>(null);
  const handledGoalNavigation = useRef<NativeGoalContextNavigation | null>(null), goalSection = useRef<HTMLDivElement>(null);
  const handledStageNavigation = useRef<NativeTaskStageNavigation | null>(null), workBody = useRef<HTMLDivElement>(null);
  const [stageFocus, setStageFocus] = useState<{ navigation: NativeTaskStageNavigation; view: WorkspaceView; intent: number } | null>(null);
  const handledFilesNavigation = useRef<NativeTurnFilesNavigation | null>(null), filesSection = useRef<HTMLDivElement>(null);
  const [filesFocus, setFilesFocus] = useState<{ navigation: NativeTurnFilesNavigation; intent: number } | null>(null);
  const [goalDestination, setGoalDestination] = useState<NativeGoalContextNavigation | null>(null);
  const record = useRef<ConversationModelRecordHandle>(null), viewIntent = useRef(0);
  const currentResult = useRef<ConversationResultHandle>(null);
  const hasBeenVisible = useRef(visible), wasVisible = useRef(visible);
  const { view } = selection;
  const shown = (section: WorkspaceView) => !tabbed || view === section;
  const observationKey = frame?.snapshot ? taskCenterSnapshotKey(frame.snapshot) : '';
  const canFollowMaterial = visible && !!frame?.snapshot && !frame.taskRead;
  const modelResultRegistered = frame?.snapshot?.steps.some(step => step.kind === 'model' && step.resultId);
  const receiptStepRegistered = frame?.snapshot?.steps.some(step => step.kind === 'confirmation');
  const verifyDeliverable = frame?.turn?.material === 'retained' && Boolean(frame.turn.quoteDeliverable || frame.observation?.capabilityBinding)
    && !!frame.snapshot && taskCenterSnapshotTerminal(frame.snapshot);
  const lifetime = useMemo(() => ({ mounted: false }), [binding]);
  useLayoutEffect(() => { lifetime.mounted = true; return () => { lifetime.mounted = false; }; }, [lifetime]);
  const live = useRef({ binding, activeId: operator.activeId, running: operator.active.running, hasOriginal: operator.active.hasOriginal,
    readingOriginal: operator.readingOriginal, draftLocation: operator.draftFileLocation, visible, view, frame, observationKey });
  live.current = { binding, activeId: operator.activeId, running: operator.active.running, hasOriginal: operator.active.hasOriginal,
    readingOriginal: operator.readingOriginal, draftLocation: operator.draftFileLocation, visible, view, frame, observationKey };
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
    setResultDestination(null); setReceiptDestination(null); setGoalDestination(null); setReviewDestination(null); setStageFocus(null); setFilesFocus(null);
    if (next !== 'results') setInspectResult(null);
    setSelection(previous => ({ ...previous, view: next, manual: true,
      pending: previous.pending?.view === next ? undefined : previous.pending }));
  };
  const openStage = (target: WorkspaceStage, origin: Element) => {
    if (!current()) return;
    const observed = live.current.frame, task = observed?.turn?.task;
    if (target.review && (!observed?.turn || !task || !observed.snapshot || observed.historical
      || observed.turn.material !== 'retained' || taskWorkspaceStage(observed)?.key !== target.key)) return;
    chooseView(target.view);
    if (target.review && observed?.turn && task) setReviewDestination({ conversationId: observed.conversationId,
      admissionKey: observed.turn.admissionKey, turnId: observed.turn.turnId, taskId: task.taskId,
      observationKey: live.current.observationKey, section: target.review, origin });
  };
  useLayoutEffect(() => {
    if (!visible) { viewIntent.current++; setInspectResult(null); setResultDestination(null); setReceiptDestination(null); setGoalDestination(null); setReviewDestination(null); setStageFocus(null); setFilesFocus(null);
      if (wasVisible.current && stageNavigation) onStageNavigationHandled?.(stageNavigation);
      if (wasVisible.current && filesNavigation) onFilesNavigationHandled?.(filesNavigation); }
    if (tabbed && wasVisible.current && !visible)
      setSelection(previous => previous.manual ? previous : { ...previous, manual: true });
    wasVisible.current = visible;
  }, [visible, tabbed]);
  const matchesStageNavigation = (navigation: NativeTaskStageNavigation) => {
    const observed = live.current.frame, turn = observed?.turn;
    return current() && navigation.owner === live.current.draftLocation && !!observed && !observed.taskRead && turn?.material === 'retained'
      && observed.conversationId === navigation.conversationId && turn.admissionKey === navigation.admissionKey
      && turn.turnId === navigation.turnId && turn.task?.taskId === navigation.taskId && turn.task.runId === navigation.runId
      && live.current.observationKey === navigation.observationKey && taskWorkspaceStage(observed)?.key === navigation.stageKey;
  };
  useLayoutEffect(() => {
    if (!stageNavigation || handledStageNavigation.current === stageNavigation || !visible) return;
    handledStageNavigation.current = stageNavigation;
    onStageNavigationHandled?.(stageNavigation);
    if (!matchesStageNavigation(stageNavigation)) return;
    const target = taskWorkspaceStage(live.current.frame)!;
    openStage(target, stageNavigation.origin);
    if (!target.review) setStageFocus({ navigation: stageNavigation, view: target.view, intent: viewIntent.current });
  }, [stageNavigation, visible, observationKey]);
  useLayoutEffect(() => {
    if (!stageFocus || !visible || view !== stageFocus.view) return;
    const request = requestAnimationFrame(() => {
      const { navigation } = stageFocus, section = workBody.current;
      if (!section || viewIntent.current !== stageFocus.intent || !matchesStageNavigation(navigation)) return;
      const focused = section.ownerDocument.activeElement;
      const entry = navigation.opening
        ? section.closest('[role="dialog"], [role="complementary"]')?.querySelector('button, a[href], [tabindex="0"]') : null;
      if (focused === navigation.origin || focused === section.ownerDocument.body || focused === entry) {
        section.focus({ preventScroll: true }); section.scrollIntoView({ block: 'nearest' });
      }
      setStageFocus(previous => previous === stageFocus ? null : previous);
    });
    return () => cancelAnimationFrame(request);
  }, [stageFocus, visible, view, observationKey]);
  const matchesFilesNavigation = (navigation: NativeTurnFilesNavigation) => {
    const observed = live.current.frame, turn = observed?.turn, snapshot = observed?.snapshot;
    return !!aiConversationOriginalFilesApi && current() && !live.current.readingOriginal && navigation.owner === live.current.draftLocation
      && !!observed && turn?.material === 'retained' && !!snapshot && snapshot.taskId === turn.task?.taskId
      && snapshot.sceneCode === turn.capabilityCode && snapshot.sceneVersion === turn.capabilityVersion
      && observed.conversationId === navigation.conversationId && turn.admissionKey === navigation.admissionKey
      && turn.turnId === navigation.turnId && turn.task?.taskId === navigation.taskId && turn.task.runId === navigation.runId
      && turn.original.inputRef === navigation.originalInputRef && turn.requestHash === navigation.requestHash
      && live.current.observationKey === navigation.observationKey;
  };
  useLayoutEffect(() => {
    if (!filesNavigation || handledFilesNavigation.current === filesNavigation || !visible) return;
    handledFilesNavigation.current = filesNavigation;
    onFilesNavigationHandled?.(filesNavigation);
    if (!matchesFilesNavigation(filesNavigation)) return;
    chooseView('results');
    setFilesFocus({ navigation: filesNavigation, intent: viewIntent.current });
  }, [filesNavigation, visible, observationKey]);
  useLayoutEffect(() => {
    if (!filesFocus || !visible || !shown('results')) return;
    const request = requestAnimationFrame(() => {
      const { navigation } = filesFocus, section = filesSection.current;
      setFilesFocus(previous => previous === filesFocus ? null : previous);
      if (!section || viewIntent.current !== filesFocus.intent || !matchesFilesNavigation(navigation)) return;
      const focused = section.ownerDocument.activeElement;
      const entry = navigation.opening
        ? section.closest('[role="dialog"], [role="complementary"]')?.querySelector('button, a[href], [tabindex="0"]') : null;
      if (focused === navigation.origin || focused === section.ownerDocument.body || focused === entry) {
        section.focus({ preventScroll: true }); section.scrollIntoView({ block: 'nearest' });
      }
    });
    return () => cancelAnimationFrame(request);
  }, [filesFocus, visible, view, observationKey]);
  useLayoutEffect(() => {
    if (!resultNavigation || resultNavigation === handledNavigation.current || !visible) return;
    const currentFrame = live.current.frame;
    if (!retained() || currentFrame?.turn?.task?.taskId !== resultNavigation.taskId
      || resultNavigation.section === 'model-controls' && currentFrame.historical) return;
    handledNavigation.current = resultNavigation;
    // Polling can withdraw the result while the pane opens. The result view
    // may refocus only after it reads the exact run and result again.
    chooseView('results'); setResultDestination(resultNavigation);
  }, [resultNavigation, visible, frame?.turn?.task?.taskId, frame?.historical]);
  useLayoutEffect(() => {
    if (!goalNavigation || handledGoalNavigation.current === goalNavigation || !visible || !goalContextCurrent()
      || goalNavigation.owner !== operator.draftFileLocation) return;
    handledGoalNavigation.current = goalNavigation;
    chooseView('results'); setGoalDestination(goalNavigation);
    onGoalNavigationHandled?.(goalNavigation);
  }, [goalNavigation, visible, goalFields, operator.active.running, operator.draftFileLocation]);
  useEffect(() => {
    const section = goalSection.current;
    if (!goalDestination || !section || !editingGoal() || goalDestination.owner !== operator.draftFileLocation) return;
    const intent = viewIntent.current;
    const request = requestAnimationFrame(() => {
      if (!section.isConnected || !editingGoal() || viewIntent.current !== intent || live.current.draftLocation !== goalDestination.owner) return;
      const focused = section.ownerDocument.activeElement;
      const entry = goalDestination.opening
        ? section.closest('[role="dialog"], [role="complementary"]')?.querySelector('button, a[href], [tabindex="0"]') : null;
      if (focused === goalDestination.origin || focused === section.ownerDocument.body || focused === entry) {
        section.focus({ preventScroll: true }); section.scrollIntoView({ block: 'nearest' });
      }
      setGoalDestination(previous => previous === goalDestination ? null : previous);
    });
    return () => cancelAnimationFrame(request);
  }, [goalDestination, visible, view, goalFields, operator.draftFileLocation]);
  const openResult = async (resultId: string, origin: Element | null, source: 'activity' | 'plan' | 'recovery', sourceCurrent = () => true) => {
    const sourcePane = source === 'recovery' ? 'activity' : source;
    if (!visiblePane(sourcePane) || !sourceCurrent()) throw Error('AI_SCOPE_CHANGED');
    const target = taskResultTarget(live.current.frame, resultId);
    if (!target) throw Error('AI_RESOURCE_UNAVAILABLE');
    const observation = source === 'activity' ? {} : { observationKey: live.current.observationKey };
    if (target.kind === 'current') {
      chooseView('results'); setInspectResult({ ...target, ...observation, origin }); return;
    }
    const reader = record.current;
    if (!reader) throw Error('AI_RESOURCE_UNAVAILABLE');
    const intent = ++viewIntent.current, basis = live.current.observationKey;
    const reading = () => intent === viewIntent.current && visiblePane(sourcePane) && sourceCurrent();
    await reader.readResult(target.reference, reading);
    if (!reading()) throw Error('AI_SCOPE_CHANGED');
    const latest = taskResultTarget(live.current.frame, resultId);
    if (live.current.observationKey !== basis || latest?.kind !== 'saved' || latest.reference.runId !== target.reference.runId)
      throw Error('AI_REVISION_CONFLICT');
    chooseView('results');
    if (origin && origin.ownerDocument.activeElement === origin) setInspectResult({ ...target, ...observation, origin });
  };
  const openActivityResult = (resultId: string, origin: Element | null) => openResult(resultId, origin, 'activity');
  const planNavigation: NonNullable<AgentTaskPlanProps['resultNavigation']> = {
    canOpen: reference => visiblePane('plan') && Boolean(planResultTarget(live.current.frame, reference)),
    open: async (reference, origin, sourceCurrent) => {
      if (!visiblePane('plan') || !sourceCurrent()) throw Error('AI_SCOPE_CHANGED');
      const target = planResultTarget(live.current.frame, reference);
      if (!target) throw Error('AI_REVISION_CONFLICT');
      if (target.kind === 'model') {
        await openResult(target.resultId, origin, 'plan', () => sourceCurrent()
          && planResultTarget(live.current.frame, reference)?.kind === 'model');
      } else {
        if (!origin?.isConnected) throw Error('AI_SCOPE_CHANGED');
        chooseView('results');
        setReceiptDestination({ taskId: reference.task.taskId, ...target.step, origin, observationKey: live.current.observationKey });
      }
    },
  };
  const openActivityReceipt = (step: ActivityReceiptStep, origin: Element, expectedObservationKey?: string) => {
    if (!visiblePane('activity') || expectedObservationKey !== undefined && live.current.observationKey !== expectedObservationKey) return;
    const taskId = receiptTaskId(live.current.frame, step);
    if (!taskId) return;
    chooseView('results');
    setReceiptDestination({ taskId, runId: step.runId, stepId: step.stepId, stepRevision: step.stepRevision, origin,
      ...(expectedObservationKey !== undefined ? { observationKey: expectedObservationKey } : {}) });
  };
  const recoveryNavigation: ConversationRecoveryResultNavigation = {
    canOpen: target => {
      const observed = live.current.frame, turn = observed?.turn, snapshot = observed?.snapshot;
      if (!tabbed || !visiblePane('activity') || !observed || observed.taskRead || !turn?.task || turn.material !== 'retained'
        || !snapshot || snapshot.taskId !== target.taskId || turn.task.taskId !== target.taskId
        || snapshot.sceneCode !== turn.capabilityCode || snapshot.sceneVersion !== turn.capabilityVersion) return false;
      const steps = snapshot.steps.filter(step => step.runId === target.runId && step.stepId === target.stepId
        && step.revision === target.stepRevision);
      if (steps.length !== 1) return false;
      if (target.kind === 'receipt') {
        const step = steps[0], evidence = target.evidence;
        if (step.kind !== 'confirmation' || step.status !== evidence.status) return false;
        return receiptTaskId(observed, target) === target.taskId;
      }
      const step = steps[0];
      if (step.kind !== 'model') return false;
      if (target.evidence.kind === 'recovery_unknown') return step.status === 'unknown' && step.resultId === undefined;
      return step.status === target.evidence.status && step.resultId === target.resultId
        && taskResultTarget(observed, target.resultId)?.reference.runId === target.runId;
    },
    open: async (target, origin, sourceCurrent) => {
      if (!origin.isConnected || !sourceCurrent() || !recoveryNavigation.canOpen(target)) throw Error('AI_SCOPE_CHANGED');
      // Ordinary task polling can replace the frame object while preserving
      // the same verified Task waterline. Keep this user initiated read alive
      // across that presentation refresh, while still rechecking the current
      // frame and permission before every destination step.
      const basis = live.current.observationKey;
      const selected = () => sourceCurrent() && live.current.observationKey === basis
        && recoveryNavigation.canOpen(target);
      if (target.kind === 'model' && target.evidence.kind === 'recovery_unknown') {
        const reader = record.current;
        const reference: RecoveryModelResult = { runId: target.runId, stepId: target.stepId,
          stepRevision: target.stepRevision, resultId: target.resultId };
        const intent = ++viewIntent.current, expectedObservationKey = basis;
        const reading = () => intent === viewIntent.current && visiblePane('activity') && selected();
        if (!reader) throw Error('AI_RESOURCE_UNAVAILABLE');
        await reader.readRecoveryResult(reference, reading);
        const latest = live.current.frame?.snapshot?.steps.filter(step => step.kind === 'model' && step.runId === target.runId
          && step.stepId === target.stepId && step.revision === target.stepRevision && step.status === 'unknown' && step.resultId === undefined);
        if (!reading() || live.current.observationKey !== expectedObservationKey || latest?.length !== 1)
          throw Error('AI_REVISION_CONFLICT');
        chooseView('results');
        if (origin.ownerDocument.activeElement === origin) setInspectResult({ kind: 'saved', reference: { runId: target.runId, resultId: target.resultId },
          observationKey: expectedObservationKey, origin });
      } else if (target.kind === 'model') await openResult(target.resultId, origin, 'recovery', selected);
      else {
        if (!selected()) throw Error('AI_SCOPE_CHANGED');
        openActivityReceipt(target, origin, basis);
      }
    },
  };
  const preserveInteraction = () => {
    if (!current()) return;
    viewIntent.current++;
    setGoalDestination(null); setReviewDestination(null); setStageFocus(null); setFilesFocus(null);
    if (live.current.view === 'results') { setInspectResult(null); setResultDestination(null); setReceiptDestination(null); }
    setSelection(previous => previous.manual ? previous : { ...previous, manual: true });
  };
  useEffect(() => { selections.set(binding, selection); }, [binding, selections, selection]);
  const stage = taskWorkspaceStage(frame);
  const registered = useMemo(() => registeredResultKeys(frame?.snapshot), [frame?.snapshot]);
  const resultKey = frame?.result?.status === 'observed' && frame.result.result.status === 'available'
    ? JSON.stringify([frame.result.result.runId, frame.result.result.resultId]) : undefined;
  useEffect(() => {
    const firstReveal = visible && !hasBeenVisible.current;
    if (visible) hasBeenVisible.current = true;
    if (!tabbed || !retained() || !stage) return;
    setSelection(previous => {
      const newResult = resultKey && resultKey !== previous.resultKey;
      const newRegistration = registered.find(key => !previous.registered?.has(key));
      if (stage.key === previous.stageKey && !newResult && !newRegistration) {
        if (firstReveal && previous.pending && !previous.manual)
          return { ...previous, view: previous.pending.view, pending: undefined };
        return previous;
      }
      const next: WorkspaceStage = (newResult || newRegistration) && (stage.view === 'plan' || frame?.snapshot?.status === 'waiting_external')
        ? { key: newRegistration ?? resultKey ?? stage.key, view: 'results',
          notice: ['原任务有新的成果记录，可查看已登记的结果或核对原收据。', 'New task material is registered. Review the result or verify its original receipt.'],
          action: ['查看当前成果', 'View current results'] } : stage;
      const follow = visible && !previous.manual;
      const reviewableUpdate = next.view === 'reviews' || next.view === 'results';
      return { ...previous, stageKey: stage.key, resultKey: resultKey ?? previous.resultKey,
        registered: newRegistration ? new Set(registered) : previous.registered,
        view: follow ? next.view : previous.view,
        pending: !follow && (!visible || previous.view !== next.view || reviewableUpdate) ? next : undefined };
    });
  }, [tabbed, stage?.key, registered, resultKey, visible]);
  const withdrawDrafts = () => {
    const taskId = live.current.frame?.turn?.task?.taskId;
    if (taskId) withdrawReviewDrafts(currentSessionSignal(), operator.identity, taskId);
  };
  const deny = () => {
    if (!retained()) return;
    withdrawDrafts(); contextDraft.forget(); setAnswer(null); setQuote(null); selections.clear(); operator.retract();
  };
  const admissionChanged = () => {
    if (frame && retained()) { withdrawDrafts(); operator.withholdOriginalMaterial(frame, 'admission'); }
  };
  const originalUnavailable = () => {
    if (frame && retained()) { withdrawDrafts(); operator.withholdOriginalMaterial(frame, 'conversation'); }
  };
  const allowed = operator.current();
  const pending = allowed && tabbed && stage ? selection.pending : undefined;
  const attention = frame?.historical && (!nativeClosedTurn(frame) || frame.readyForNext) ? null : pending?.view ?? null;
  useEffect(() => {
    onAttention?.(attention);
    return () => onAttention?.(null);
  }, [onAttention, attention]);
  useEffect(() => { if (!allowed) selections.clear(); }, [allowed, selections]);
  if (!allowed) return null;
  return <>
    {tabbed && <Tabs activeKey={view} onChange={key => chooseView(key as WorkspaceView)} items={[
      { key: 'results', label: label('成果', 'Results') }, { key: 'plan', label: label('计划', 'Plan') },
      { key: 'reviews', label: label('审批', 'Reviews') }, { key: 'activity', label: label('记录', 'Activity') },
    ]} />}
    {pending && <div className="panel-toolbar">
      <p role="status">{label(...pending.notice)}</p>
      <Button onClick={event => openStage(pending, event.currentTarget)}>{label(...pending.action)}</Button>
    </div>}
    <div className="operator-work-body" ref={workBody} tabIndex={-1} aria-label={label('原任务工作区', 'Original task workspace')}
      onPointerDownCapture={preserveInteraction} onKeyDownCapture={preserveInteraction} onFocusCapture={preserveInteraction}>
    <ContentTransition value={`${binding}${tabbed ? `:${view}` : ''}`}>
      <div hidden={!shown('results')} inert={!shown('results')}>
      {(frame?.contextTurns ?? 0) >= 7 && <div className="operator-artifact">
        <p role="status">{(frame!.contextTurns! > 8)
          ? label('已达到本对话的历史上限。可继续查看原结果，或新开对话处理下一个目标。', 'This conversation reached its history limit. Review the original result or start a new goal.')
          : label('单轮最多参考 8 个前序轮次。建议缩小本次目标，或新开对话。', 'Each request can use up to 8 previous turns. Narrow the goal or start a new conversation.')}</p>
        <Button onClick={() => operator.createConversation()}>{label('开始独立新目标', 'Start a new goal')}</Button>
      </div>}
      {operator.capability.nativeScene === 'order_explanation' && goalFields && <div className="operator-artifact"
        ref={goalSection} tabIndex={-1} aria-label={label('本次订单条件', 'Order context for this goal')}>
        {tabbed && visible && shown('results') && !operator.active.running && <ConversationOrderPicker
          value={operator.orderId} current={editingGoal} onSelect={contextDraft.setOrderId} queryDraft={operator.orderSearchDraft} />}
        <label>{label('订单编号', 'Order ID')}<Input value={operator.orderId} maxLength={191} disabled={operator.active.running}
          onChange={event => contextDraft.setOrderId(event.currentTarget.value)} placeholder={label('填写原订单编号', 'Enter the original order ID')} /></label>
        <label>{label('本次订单问题', 'Order question')}<Select value={operator.orderQuestion || undefined} disabled={operator.active.running} placeholder={label('明确选择本次问题', 'Choose a question')}
          options={[{ value: 'status', label: label('订单状态', 'Order status') }, { value: 'fees', label: label('费用', 'Charges') }, { value: 'payments', label: label('支付与退款', 'Payments and refunds') }, { value: 'next_steps', label: label('下一步', 'Next steps') }]}
          onChange={contextDraft.setOrderQuestion} /></label>
        <p className="operator-caption">{label('发送时按当前权限读取这笔订单的所选问题。', 'Sending reads the selected information for this order using your current permissions.')}</p>
      </div>}
      {operator.capability.nativeScene === 'opening_diagnosis' && goalFields && <div className="operator-artifact"
        ref={goalSection} tabIndex={-1} aria-label={label('本次检查分区', 'Sections to check')}>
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
        {!frame.snapshot && !frame.taskRead && frame.phase !== 'unknown' && frame.turn && <p role="status">
          {frame.turn.task ? label('正在核对原任务状态。', 'Checking the original task status.')
            : label('原请求已受理，等待原任务定位。', 'The request was admitted. Waiting for its original task.')}
        </p>}
        {frame.snapshot && !frame.taskRead && <div className="panel-toolbar">
          <p role="status">{label('任务状态', 'Task status')} · {label(...taskLabels[frame.snapshot.status])}</p>
          <ActionButton variant="secondary" label={operator.stoppedReply || operator.receivingReply
            ? operator.receivingReply === 'watching' ? label('停止接收', 'Stop receiving') : label('核对并继续接收', 'Check and continue receiving')
            : operator.taskObservation.status === 'watching' ? label('停止刷新状态', 'Stop refreshing status') : label('自动刷新状态', 'Refresh status automatically')}
            disabled={operator.readingOriginal || !!operator.stoppedReply && !operator.canContinueReceiving}
            successLabel={label('状态刷新设置已更新', 'Status refresh settings updated')}
            onAction={async () => { if (!current()) throw Error('AI_SCOPE_CHANGED');
              if (operator.stoppedReply) await operator.continueReceiving(operator.stoppedReply);
              else if (operator.receivingReply === 'watching') operator.stopReceiving();
              else if (operator.receivingReply) await operator.continueReceiving();
              else if (operator.taskObservation.status === 'watching') operator.taskObservation.pause(); else operator.taskObservation.resume(); }} />
        </div>}
        {frame.turn?.task && frame.snapshot && <ConversationTaskHandoff identity={operator.identity}
          conversationId={frame.conversationId} turn={frame.turn} snapshot={frame.snapshot}
          visible={visible && !frame.taskRead && (shown('activity') || frame.scene === 'opening_diagnosis' && shown('reviews'))}
          current={() => !live.current.readingOriginal && (visiblePane('activity') || frame.scene === 'opening_diagnosis' && visiblePane('reviews'))}
          onAccessDenied={deny} onAdmissionChanged={admissionChanged} />}
        {frame.taskRead && <div>
          <p role="status">{label('任务状态当前无法核实，旧材料已撤下，请重新读取原对话。', 'The task could not be verified. Read its original conversation to restore current material.')}</p>
          <ActionButton variant="secondary" label={label('核对原对话', 'Check original conversation')}
            disabled={operator.active.running} onAction={() => operator.readOriginal()} />
        </div>}
        {operator.taskObservation.status === 'limit' && <p className="operator-caption" role="status">
          {label('本次自动更新已停止，可重新读取任务状态。', 'This automatic update has stopped. You can read the task status again.')}</p>}
        {frame.phase === 'unknown' && <p role="status">{frame.turn && 'creation' in frame.turn
          ? nativeResultText(frame, label) : label('原结果待核对', 'Original result awaiting verification')}</p>}
        {shown('activity') && frame.snapshot && <div className="operator-run-host"><AgentRun task={label('执行记录', 'Execution record')}
          model={{ name: nativeResultModel(frame, label).name, mark: <></> }}
          statusText={label(...taskLabels[frame.snapshot.status])}
          run={nativeAgentRun(frame.snapshot, label)} autoPlay={false} activityOnly /></div>}
        {frame.historical && !frame.readyForNext && <p>{label('后续事项请通过原任务和业务页面办理。', 'Continue on the original task or business page.')}</p>}
        <div hidden={!shown('plan')} inert={!shown('plan')}>
        {frame.turn && <ConversationTaskPlan identity={operator.identity}
          conversationId={frame.conversationId} turn={frame.turn} taskSnapshot={frame.snapshot}
          current={() => visiblePane('plan')}
          resultNavigation={tabbed ? planNavigation : undefined}
          onAccessDenied={deny} onAdmissionChanged={admissionChanged} autoRead={canFollowMaterial && shown('plan')} />}
        </div>
        {frame.turn && <div hidden={!!frame.taskRead} inert={!!frame.taskRead}>
          <div hidden={tabbed && view !== 'results' && view !== 'reviews'} inert={tabbed && view !== 'results' && view !== 'reviews'}>
          <ConversationResult ref={currentResult} key={binding} identity={operator.identity} conversationId={frame.conversationId} turn={frame.turn}
            current={retained} embedded autoRead={visible && !frame.taskRead
              && (!operator.active.running || canFollowMaterial && modelResultRegistered && shown('results'))}
            presentationVisible={visible && !frame.taskRead && (!tabbed || view === 'results' || view === 'reviews')}
            taskSnapshot={frame.snapshot} readOnly={frame.historical} onAccessDenied={deny} onAdmissionChanged={admissionChanged}
            inspectResult={inspectResult?.kind === 'current' && (!inspectResult.observationKey || inspectResult.observationKey === observationKey)
              ? inspectResult : undefined} resultNavigation={resultDestination}
            reviewNavigation={reviewDestination?.observationKey === observationKey ? reviewDestination : null}
            view={tabbed ? view === 'reviews' ? 'reviews' : 'results' : undefined} onReviewRequested={tabbed ? () => chooseView('reviews') : undefined}
            onResultChange={(value, basis) => {
              // While the send owns the reply, keep the verified result read
              // in this pane. The original send publishes its own reply.
              if (!live.current.running) operator.resultChanged(frame, value, basis);
            }} onAnswerReceipt={frame.scene === 'quote_clarification' && !frame.historical ? setAnswer : undefined} />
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
          {frame.snapshot && aiConversationOriginalFilesApi && <div ref={filesSection} tabIndex={-1} aria-label={label('本轮附件', 'Files from this turn')}>
          <ConversationOriginalFiles identity={operator.identity}
            conversationId={frame.conversationId} turn={frame.turn} observationKey={observationKey}
            visible={visible && !frame.taskRead && shown('results')} current={() => visiblePane('results')}
            onAccessDenied={deny} onAdmissionChanged={admissionChanged} /></div>}
          {(tabbed || frame.scene === 'quote_clarification') && frame.turn.task && <ConversationBusinessResults
            key={binding} identity={operator.identity} conversationId={frame.conversationId}
            turn={frame.turn} revision={frame.snapshot?.revision} observationKey={observationKey} current={() => visiblePane('results')}
            onAccessDenied={deny} onAdmissionChanged={admissionChanged}
            receiptNavigation={!receiptDestination?.observationKey || receiptDestination.observationKey === observationKey ? receiptDestination : null}
            autoRead={canFollowMaterial && shown('results') && (receiptStepRegistered || verifyDeliverable)} verifyDeliverable={verifyDeliverable} />}
          {frame.scene === 'order_explanation' && observationKey && <ConversationOrderHandoff
            identity={operator.identity} conversationId={frame.conversationId} turn={frame.turn} observationKey={observationKey}
            current={() => visiblePane('results') && live.current.observationKey === observationKey} readOnly={frame.historical}
            onAccessDenied={deny} onAdmissionChanged={admissionChanged} />}
          {tabbed && <ConversationResultHistory identity={operator.identity} conversationId={frame.conversationId}
            capabilityCode={frame.scene} selectedAdmission={frame.turn.admissionKey}
            visible={visible && !frame.taskRead && shown('results')} current={() => visiblePane('results')}
            onAccessDenied={deny} onOriginalUnavailable={originalUnavailable} />}
          </div>
          <div hidden={!shown('reviews')} inert={!shown('reviews')}>
          {frame.scene === 'quote_clarification' && !frame.historical && <>
            <ConversationQuoteConfirmation identity={operator.identity} conversationId={frame.conversationId} turn={frame.turn}
              answer={answer} current={() => visiblePane('reviews')} onAccessDenied={deny} onQuoteSource={setQuote}
              onInputRequested={(origin, target) => {
                const turn = frame.turn, snapshot = frame.snapshot;
                if (!visiblePane('reviews') || live.current.frame !== frame || frame.historical || frame.taskRead || !snapshot
                  || turn?.material !== 'retained' || !turn.task || 'creation' in turn || snapshot.taskId !== turn.task.taskId
                  || snapshot.sceneCode !== turn.capabilityCode || snapshot.sceneVersion !== turn.capabilityVersion) return;
                currentResult.current?.focusInput(origin, target);
              }} />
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
            current={() => visiblePane('activity')} onAccessDenied={deny} onAdmissionChanged={admissionChanged}
            describeTaskStatus={status => label(...taskLabels[status])}
            canOpenResult={resultId => taskResultTarget(frame, resultId) !== null} onOpenResult={openActivityResult}
            canOpenReceipt={step => Boolean(receiptTaskId(frame, step))} onOpenReceipt={openActivityReceipt} />}
          {!frame.taskRead && !frame.historical && frame.turn?.task && <TaskCancellation key={frame.turn.task.taskId} taskId={frame.turn.task.taskId} identity={operator.identity} current={() => visiblePane('activity')} onAccessDenied={deny} />}
          {!frame.taskRead && frame.turn?.task && <ConversationTaskRecovery
            identity={operator.identity} conversationId={frame.conversationId} turn={frame.turn} snapshot={frame.snapshot}
            readOnly={frame.historical} current={() => visiblePane('activity')} onAccessDenied={deny} onAdmissionChanged={admissionChanged}
            resultNavigation={tabbed ? recoveryNavigation : undefined} />}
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

const stepProgressLabels = [
  ['running', '执行中', 'Running'], ['pending', '待执行', 'Pending'], ['unknown', '待核对', 'Awaiting verification'],
  ['failed', '失败', 'Failed'], ['cancelled', '已取消', 'Cancelled'], ['succeeded', '已完成', 'Completed'],
] as const;

/** Summarize the same verified Task used by the workspace without exposing step inputs or adding a reader. */
export function NativeTaskReplyProgress({ snapshot, current }: { snapshot: NonNullable<NativeFrame['snapshot']>; current: boolean }) {
  const { locale, t } = useAiManagementLocale();
  const label = (zh: string, en: string) => locale === 'en-US' ? en : t(zh);
  type StepStatus = NonNullable<NativeFrame['snapshot']>['steps'][number]['status'];
  const groups = {
    model: { name: label('模型步骤', 'Model steps'), counts: new Map<StepStatus, number>() },
    confirmation: { name: label('确认步骤', 'Confirmation steps'), counts: new Map<StepStatus, number>() },
    other: { name: label('其他步骤', 'Other steps'), counts: new Map<StepStatus, number>() },
  };
  for (const step of snapshot.steps) {
    const { counts } = groups[step.kind ?? 'other'];
    counts.set(step.status, (counts.get(step.status) ?? 0) + 1);
  }
  const guidance = snapshot.status === 'waiting_input' ? label('请在成果区查看原问题。', 'Review the original question in the workspace.')
    : snapshot.status === 'waiting_confirmation' ? label('请在成果区查看原确认材料。', 'Review the original confirmation in the workspace.') : '';
  const statusLabel = current ? label('原任务状态', 'Original task status') : label('最近核实的任务状态', 'Last verified task status');
  return <section className="chat-markdown" aria-label={label('原任务进度', 'Original task progress')}>
    <p className="chat-state-label" role="status">
      {statusLabel} · {label(...taskLabels[snapshot.status])}{guidance && <> · {guidance}</>}
    </p>
    {snapshot.steps.length > 0 && <ul aria-label={label('已登记步骤', 'Registered steps')}>
      {Object.entries(groups).map(([kind, { name, counts }]) => counts.size > 0 && <li key={kind}>
        <strong>{name}</strong>{' · '}{stepProgressLabels.flatMap(([status, zh, en]) => {
          const count = counts.get(status);
          return count ? [`${label(zh, en)} ${count}`] : [];
        }).join(' · ')}
      </li>)}
    </ul>}
  </section>;
}

function NativeRoundClosure({ frame, showRecovery, current, onAccessDenied, onPrepared }: {
  frame: NativeFrame; showRecovery: boolean; current(): boolean; onAccessDenied(): void; onPrepared(): void;
}) {
  const { aiConversationsApi } = useRentalAssistant();

  const operator = useOperator();
  const chatId = operator.activeId;
  const [rotating, setRotating] = useState(false);
  const admissionKey = `ai-conversation-admission:${operator.identity}:${frame.conversationId}`;
  const closureKey = `ai-conversation-closure:${operator.identity}:${frame.conversationId}`;
  const admission = useMemo(() => {
    let storage: Storage | undefined; try { storage = sessionStorage; } catch { /* cannot rotate without original journals */ }
    return new ConversationAdmissionSession(frame.conversationId, aiConversationsApi, current, storage, admissionKey);
  }, [operator.identity, frame.conversationId, frame.turn?.admissionKey]);
  useEffect(() => { admission.activate(); return () => admission.dispose(); }, [admission]);
  let storageReadable = false, closurePending = false;
  try {
    closurePending = sessionStorage.getItem(closureKey) !== null;
    storageReadable = true;
  }
  catch { /* unreadable storage does not expose a closing action */ }
  const closed = nativeClosedTurn(frame);
  if (storageReadable && !closurePending && !rotating && !frame.readyForNext && !operator.active.running && frame.turn
    && frame.observation && closed) {
    return showRecovery ? <ConversationClosedRoundRecovery conversationId={frame.conversationId} turn={frame.turn}
      revision={frame.observation.revision} current={current} onAccessDenied={onAccessDenied} onRecovered={async (proof, signal) => {
        const closureCleared = () => current() && !signal.aborted && sessionStorage.getItem(closureKey) === null;
        if (!closureCleared() || operator.native.locatorsSnapshot().some(item => item.pending && item.chatId !== chatId)) throw Error('AI_RESULT_UNKNOWN');
        if (sessionStorage.getItem(admissionKey) !== null)
          await admission.resumeRotation(aiConversationsApi, closureCleared, proof, signal,
            () => operator.native.acknowledgeClosedRound(chatId, proof, signal, current));
        await operator.native.nextRound(chatId, proof, signal, current);
        if (current() && !signal.aborted) onPrepared();
      }} /> : null;
  }
  // A task deep link may select an older turn of the same conversation. Its
  // work area must not expose closure/rotation for another turn's journal.
  if (frame.requestedAdmissionKey && frame.observation?.currentTurn?.admissionKey !== frame.requestedAdmissionKey
    && closed?.admissionKey !== frame.requestedAdmissionKey) return null;
  if (frame.historical && (!closed || !closurePending && !rotating)) return null;
  return <ConversationClosure identity={operator.identity} conversationId={frame.conversationId} observation={frame.observation ?? null}
    current={current} presentationVisible={showRecovery} canClose={admission.canClose(frame.observation ?? null)}
    beforeClose={observation => admission.assertClosure(observation)}
    onChanged={() => operator.readOriginal()} onRotate={async (proof, acknowledge, signal) => {
      if (!frame.turn || proof.turnId !== frame.turn.turnId || proof.originalInputRef !== frame.turn.original.inputRef)
        throw Error('AI_ORIGINAL_LOCATOR_CHANGED');
      // Clearing the closure journal may rerender before the final empty-head
      // read. Keep the initiating control mounted for that same read.
      setRotating(true);
      try {
        await admission.rotate(aiConversationsApi, proof.operationKey, proof, () => {
          acknowledge();
          operator.native.acknowledgeClosedRound(chatId, proof, signal, current);
        }, signal);
        await operator.native.nextRound(chatId, proof, signal, current);
        if (current() && !signal.aborted) onPrepared();
      } finally { setRotating(false); }
    }} />;
}
