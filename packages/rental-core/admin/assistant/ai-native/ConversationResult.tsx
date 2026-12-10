import type { AiConversationsApi } from "../api/aiConversations";
import type { createAiTaskCenterApi } from "@rental-os/rental-legacy-ai-admin/source/api/aiTaskCenter";
type AiTaskCenterApi = ReturnType<typeof createAiTaskCenterApi>;
import { useRentalAssistant } from "../host";
/** Original admission plus server-proven model successors in the chat host.
 * Display candidates only open the existing human review. Explicit approval,
 * answers and model controls retain their original keys/receipts; reopening
 * and result reads never start another model or business action. */
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore,
  type ForwardedRef } from 'react';
import { AI_CONVERSATION_DRAFT_VERSION, AI_TASK_CENTER_ENTRY_PERMISSIONS, validateAiConversationTaskResultDraft,
  type AiConversationTurnObservationDraft, type AiTaskModelObservationDraft, type AiWorkbenchModelControlObservation, type AiTaskSnapshotDraft } from '@rental-os/shared';



import { ActionButton, Alert } from "@rental-os/platform-admin/ui";

import { VisibleObservationBoundary } from "@rental-os/rental-legacy-ai-admin/source/ai-native/VisibleObservationBoundary";
import { useVisibleObservationHost } from "@rental-os/rental-legacy-ai-admin/source/ai-native/VisibleObservationHost";
import { TaskWorkbenchDisplay } from "@rental-os/rental-legacy-ai-admin/source/ai-native/TaskWorkbenchDisplay";
import { TaskWorkbenchModelControlProvider } from "@rental-os/rental-legacy-ai-admin/source/ai-native/TaskWorkbenchModelControls";
import { ConversationResultSources } from './ConversationResultSources';
import { ConversationModelCopy } from './ConversationModelCopy';
import { TaskModelSummary } from '../ai-operator/TaskModelSummary';
import { TaskClarification, type TaskClarificationHandle, type TaskInputFocusTarget } from './TaskClarification';
import { TaskQuoteReprepare } from './TaskQuoteReprepare';
import { TaskHumanApproval } from './TaskHumanApproval';
import { createConversationWorkbenchHost, type ConversationRequestedProposal, type ConversationWorkbenchSource } from './conversation-workbench-host';
import { ModelText } from "@rental-os/rental-legacy-ai-admin/source/ai-native/ModelText";
import { formatTimestamp } from '@rental-os/rental-legacy-ai-admin/source/ai-native/formatters';
import { safeDisplayText } from "@rental-os/rental-legacy-ai-admin/source/ai-native/safe-display";
import { useAiManagementLocale } from "@rental-os/rental-legacy-ai-admin/source/ai-native/management-locale";
import type { QuoteAnswerReference } from './conversation-quote-confirmation-session';
import { conversationReadAccessDenied, conversationReceiptUnavailable } from './conversation-read-errors';
import { withdrawReviewDrafts } from './review-draft-lifetime';
import { taskCenterSnapshotKey, validateTaskCenterSnapshot } from '@rental-os/rental-legacy-ai-admin/source/ai-native/task-center-reader';
import styles from "@rental-os/rental-legacy-ai-admin/source/ai-native/AiManagement.module.css";

type Result = Awaited<ReturnType<AiConversationsApi["currentResult"]>>;
type DisplayReference = Pick<AiTaskModelObservationDraft, 'taskId' | 'runId' | 'resultId'>;
export type ConversationResultNavigation = DisplayReference & { section: 'sources' | 'model-controls'; origin: Element; opening: boolean };

export type ConversationReviewNavigation = { conversationId: string; admissionKey: string; turnId: string; taskId: string;
  observationKey: string; section: 'input' | 'approval'; origin: Element };
export type ConversationResultHandle = { focusInput(origin: Element, target?: TaskInputFocusTarget): void };
type ResultInspection = { reference: Pick<DisplayReference, 'runId' | 'resultId'>; origin: Element | null };
type ResultDisclosure = { owner: string; runId: string; resultId: string; open: boolean };
type View = { owner: string; basisKey: string; result: Result | null; display: DisplayReference | null; busy: boolean; error: boolean };
const emptyView = (owner: string, basisKey = ''): View => ({ owner, basisKey, result: null, display: null, busy: false, error: false });
const emptyReview = { busy: false, review: null, parameters: null, unavailable: false };
const noSubscribe = () => () => {};
const emptyReviewSnapshot = () => emptyReview;
export const ConversationResult = forwardRef(function ConversationResult({ identity, conversationId, turn, current, onAccessDenied, onAnswerReceipt,
  embedded = false, autoRead = false, readOnly = false, onResultChange, view: paneView, onReviewRequested, taskSnapshot,
  presentationVisible = true, inspectResult, resultNavigation, reviewNavigation, onAdmissionChanged }: {
  identity?: string; conversationId: string; turn: AiConversationTurnObservationDraft; current: () => boolean;
  onAccessDenied?: () => void;
  onAdmissionChanged?: () => void;
  onAnswerReceipt?: (receipt: QuoteAnswerReference | null) => void;
  onResultChange?: (result: Result | null, basis?: AiTaskSnapshotDraft) => void;
  /** Current persisted observation withdraws old display authority without
   * re-keying the user's draft editor or executing any original action. */
  taskSnapshot?: AiTaskSnapshotDraft;
  /** The shared pane may mirror the verified result without reporting another
   * first text observation. The original console owns the chat. */
  embedded?: boolean; autoRead?: boolean; readOnly?: boolean;
  /** Shared results/review tabs retain one source and the original review state. */
  view?: 'results' | 'reviews'; onReviewRequested?(): void;
  inspectResult?: ResultInspection;
  resultNavigation?: ConversationResultNavigation | null;
  /** Presentation only. The original question/proposal must still be read. */
  reviewNavigation?: ConversationReviewNavigation | null;
  /** Collapsing the pane suspends its display ports, not the original editor
   * or an already-dispatched human operation. It grants no new read authority. */
  presentationVisible?: boolean;
}, ref: ForwardedRef<ConversationResultHandle>) {
  const { aiConversationsApi, aiTaskCenterApi, createAiWorkbenchDisplayPort, currentSessionEpoch, currentSessionSignal, useAuthStore } = useRentalAssistant();

  const visible = useVisibleObservationHost();
  const { t } = useAiManagementLocale(), auth = useAuthStore();
  const tenantId = auth.tenant?.tenantId, workspaceId = auth.currentWorkspaceId;
  const epoch = currentSessionEpoch(), signal = currentSessionSignal();
  const authorization = JSON.stringify([tenantId, workspaceId, auth.user, epoch]);
  const reviewIdentity = identity ?? JSON.stringify([tenantId, workspaceId, auth.user?.id]);
  const owner = JSON.stringify([reviewIdentity, authorization, conversationId, turn]);
  const basisKey = taskSnapshot ? taskCenterSnapshotKey(taskSnapshot) : '';
  const [view, setView] = useState(() => emptyView(owner, basisKey)), latest = useRef(view);
  const [displayEpoch, setDisplayEpoch] = useState(0);
  const [reviewSection, setReviewSection] = useState<'input' | 'approval' | null>(null);
  const [requestedProposal, setRequestedProposal] = useState<ConversationRequestedProposal | null>(null);
  const [resultDisclosure, setResultDisclosure] = useState<ResultDisclosure | null>(null);
  const liveHost = useRef<ReturnType<typeof createConversationWorkbenchHost> | null>(null);
  const reviewRequested = useRef(onReviewRequested); reviewRequested.current = onReviewRequested;
  const request = useRef<AbortController | null>(null), generation = useRef(0), mounted = useRef(false);
  const renderGeneration = generation.current;
  const scope = useRef({ owner, basisKey, current, onAccessDenied, onResultChange, onAnswerReceipt, onAdmissionChanged });
  scope.current = { owner, basisKey, current, onAccessDenied, onResultChange, onAnswerReceipt, onAdmissionChanged };
  const inputShown = reviewSection === 'input' || !!onAnswerReceipt || paneView === 'reviews';
  const approvalShown = reviewSection === 'approval' || paneView === 'reviews';
  const presentation = useRef({ visible: presentationVisible, view: paneView, inputShown, approvalShown });
  presentation.current = { visible: presentationVisible, view: paneView, inputShown, approvalShown };
  const readVisible = useRef(autoRead || presentationVisible); readVisible.current = autoRead || presentationVisible;
  const originalMember = () => {
    const now = useAuthStore.getState();
    return currentSessionEpoch() === epoch && currentSessionSignal() === signal && !signal.aborted
      && !!now.token && now.sessionVerified && !!tenantId && !!workspaceId && !!now.user && !now.user.isSaasAdmin
      && authorization === JSON.stringify([now.tenant?.tenantId, now.currentWorkspaceId, now.user, currentSessionEpoch()]);
  };
  const ownsOriginal = () => scope.current.owner === owner && originalMember()
    && AI_TASK_CENTER_ENTRY_PERMISSIONS.some(useAuthStore.getState().hasPermission);
  const permitted = () => ownsOriginal() && !document.hidden && scope.current.current();
  const active = () => mounted.current && permitted();
  const reviewing = () => active() && presentation.current.visible && presentation.current.view !== 'results';
  const displaying = () => active() && presentation.current.visible && presentation.current.view !== 'reviews';
  const publish = (next: View) => { latest.current = next; setView(next); };
  const originalResult = (): ConversationWorkbenchSource | null => {
    const snapshot = latest.current;
    return presentation.current.visible && snapshot.owner === owner && snapshot.basisKey === scope.current.basisKey && !snapshot.busy && snapshot.result?.status === 'observed'
      && snapshot.result.result.status === 'available' ? snapshot.result : null;
  };
  const host = useMemo(() => {
    if (!turn.task || turn.material !== 'retained' || 'creation' in turn || !tenantId || !workspaceId) return null;
    const scoped = createConversationWorkbenchHost({ createAiWorkbenchDisplayPort, conversationId, turn, tenantId, workspaceId,
      source: originalResult, current: () => liveHost.current === scoped && active(),
      displaying, reviewing,
      admission: aiConversationsApi.admission, tasks: aiTaskCenterApi,
      onAdmissionUnavailable: reason => withdrawOriginalMaterial(reason),
      onReview: section => { if (readOnly || !displaying()) throw Error('AI_RESOURCE_UNAVAILABLE'); setRequestedProposal(null); setReviewSection(section); reviewRequested.current?.(); },
      onConfirmation: reference => { if (readOnly || !displaying()) throw Error('AI_RESOURCE_UNAVAILABLE'); setRequestedProposal(reference); setReviewSection('approval'); reviewRequested.current?.(); },
    });
    return scoped;
  }, [owner, displayEpoch, readOnly]);
  const reviewState = useSyncExternalStore(host?.inputReview.subscribe ?? noSubscribe,
    host?.inputReview.snapshot ?? emptyReviewSnapshot, host?.inputReview.snapshot ?? emptyReviewSnapshot);
  const clear = () => {
    generation.current++; request.current?.abort(); request.current = null; liveHost.current = null; host?.port.dispose();
    publish(emptyView(owner, scope.current.basisKey)); setReviewSection(null); setRequestedProposal(null); setDisplayEpoch(previous => previous + 1);
  };
  const deny = () => {
    if (turn.task) withdrawReviewDrafts(signal, reviewIdentity, turn.task.taskId);
    clear(); setResultDisclosure(null); scope.current.onAccessDenied?.();
  };
  function withdrawOriginalMaterial(reason: 'access_denied' | 'admission_changed') {
    if (!originalMember()) return;
    // GUI navigation may already have unmounted the editor. Withdraw its
    // parked input without publishing into another task or an unmounted view.
    if (turn.task) withdrawReviewDrafts(signal, reviewIdentity, turn.task.taskId);
    if (!mounted.current || scope.current.owner !== owner) return;
    clear(); setResultDisclosure(null);
    if (reason === 'access_denied') scope.current.onAccessDenied?.();
    else scope.current.onAdmissionChanged?.();
  }
  useEffect(() => {
    mounted.current = true; liveHost.current = host;
    if (presentation.current.visible) host?.port.activate();
    publish(emptyView(owner, basisKey));
    setReviewSection(null); setRequestedProposal(null);
    const revoke = () => { clear(); setResultDisclosure(null); };
    const revoked = () => { if (!permitted()) revoke(); };
    document.addEventListener('visibilitychange', clear); signal.addEventListener('abort', revoke, { once: true });
    const unsubscribe = useAuthStore.subscribe(revoked);
    return () => { mounted.current = false; generation.current++; request.current?.abort(); request.current = null;
      if (liveHost.current === host) liveHost.current = null;
      host?.port.dispose(); latest.current = emptyView(owner, basisKey); unsubscribe();
      document.removeEventListener('visibilitychange', clear); signal.removeEventListener('abort', revoke); };
  }, [host, owner]);
  useLayoutEffect(() => {
    if (latest.current.basisKey === basisKey) return;
    // A new Task observation invalidates the old read ports and candidates,
    // while the same original editor retains its unsent, unapproved input.
    generation.current++; request.current?.abort(); request.current = null;
    host?.port.suspend(); host?.inputReview.clear(); publish(emptyView(owner, basisKey));
    setRequestedProposal(null); setReviewSection(null);
  }, [owner, host, basisKey]);
  useEffect(() => {
    if (!presentationVisible) host?.port.suspend();
    else if (active() && originalResult()) host?.port.activate();
  }, [host, presentationVisible]);
  useLayoutEffect(() => {
    if (autoRead || presentationVisible || !request.current && !latest.current.result && !latest.current.error) return;
    // Withdraw the displayed result on collapse even if its read already
    // ended. The original approval editors retain their separate draft state.
    generation.current++; request.current?.abort(); request.current = null;
    publish(emptyView(owner, basisKey));
  }, [owner, basisKey, autoRead, presentationVisible]);
  const allowed = permitted();
  useEffect(() => { if (!allowed) clear(); }, [allowed, owner]);
  const loadOriginalResult = async (control: AiWorkbenchModelControlObservation | undefined, abort: AbortSignal, check: () => void) => {
    check();
    const reference = { draftVersion: AI_CONVERSATION_DRAFT_VERSION, conversationId, admissionKey: turn.admissionKey };
    const value = control ? await aiConversationsApi.controlResult(reference, turn, control, abort)
      : await aiConversationsApi.currentResult(reference, turn, abort);
    check();
    if (!validateAiConversationTaskResultDraft(value, reference, turn)) throw Error('AI_RESOURCE_UNAVAILABLE');
    if (control && (value.status !== 'observed' || value.result.runId !== control.runId
      || value.result.resultId !== control.resultId || value.lineage.kind !== 'model_control'
      || value.result.status !== 'available')) throw Error('AI_REVISION_CONFLICT');
    if (taskSnapshot && !control && turn.task) {
      const after = validateTaskCenterSnapshot(await aiTaskCenterApi.snapshot(turn.task.taskId, abort), turn.task.taskId); check();
      if (taskCenterSnapshotKey(after) !== basisKey) throw Error('AI_REVISION_CONFLICT');
    }
    return value;
  };
  const read = async (control?: AiWorkbenchModelControlObservation, controlSignal?: AbortSignal) => {
    if (!active() || !readVisible.current || request.current || generation.current !== renderGeneration) throw Error('AI_SCOPE_CHANGED');
    if (control && control.taskId !== turn.task?.taskId) throw Error('AI_RESOURCE_UNAVAILABLE');
    const controller = new AbortController(); request.current = controller;
    const abort = controlSignal ? AbortSignal.any([controller.signal, controlSignal]) : controller.signal;
    // Keep the display instance and its unsubmitted candidate while the
    // original result is being reread, but revoke every old read port now.
    host?.port.suspend(); publish({ ...latest.current, result: null, busy: true, error: false });
    const ownsRead = () => active() && scope.current.basisKey === basisKey && generation.current === renderGeneration && request.current === controller;
    const reading = () => ownsRead() && readVisible.current && !abort.aborted;
    try {
      const value = await loadOriginalResult(control, abort, () => {
        if (!reading()) throw Error(readVisible.current ? 'AI_SCOPE_CHANGED' : 'AI_OBSERVATION_HIDDEN');
      });
      const result = value.status === 'observed' && value.result.status === 'available' ? value.result : null;
      publish({ owner, basisKey, result: value, display: result ? { taskId: result.taskId, runId: result.runId, resultId: result.resultId } : null,
        busy: false, error: false });
      scope.current.onResultChange?.(value, control ? undefined : taskSnapshot);
      setRequestedProposal(null); if (!result) setReviewSection(null);
      if (result && presentation.current.visible) host?.port.activate();
    } catch (failure) {
      const report = reading();
      // An explicit original result or Task refusal still applies after the
      // pane suspends its read. A cancelled local read has no such authority.
      const originalRefusal = !control && originalMember() && conversationReadAccessDenied(failure, false);
      if (originalRefusal) {
        if (!embedded && turn.task) visible?.cancelTask(turn.task.taskId);
        withdrawOriginalMaterial('access_denied');
      } else if (report && conversationReadAccessDenied(failure)) {
        if (!embedded && turn.task) visible?.cancelTask(turn.task.taskId);
        deny();
      } else if (ownsRead()) {
        if (!embedded && report && turn.task) visible?.cancelTask(turn.task.taskId);
        host?.port.suspend(); publish({ ...emptyView(owner, basisKey), error: report });
        setReviewSection(null); setRequestedProposal(null);
        if (report) scope.current.onResultChange?.(null, taskSnapshot);
      }
      throw failure; }
    finally { if (request.current === controller) request.current = null; }
  };
  const currentRead = useRef(read); currentRead.current = read;
  useEffect(() => {
    if (!autoRead || !active()) return;
    // Reopening may read an existing result, never start or repeat its model.
    // Defer until commit so a StrictMode rehearsal cannot consume its read
    // generation. Failed reads remain visible and require an explicit retry.
    const frame = requestAnimationFrame(() => { if (active()) void currentRead.current().catch(() => undefined); });
    return () => cancelAnimationFrame(frame);
  }, [owner, host, autoRead, basisKey]);
  const controlHost = useMemo(() => ({ identity: owner, taskId: turn.task?.taskId ?? null,
    current: () => displaying() && liveHost.current === host,
    refresh: (value: AiWorkbenchModelControlObservation, abort: AbortSignal) => {
      if (!displaying() || liveHost.current !== host || abort.aborted) return Promise.reject(Error('AI_SCOPE_CHANGED'));
      return currentRead.current(value, abort);
    },
  }), [host, owner]);
  const { result, display, busy, error } = view.owner === owner && view.basisKey === basisKey ? view : emptyView(owner, basisKey);
  const showResult = presentationVisible && paneView !== 'reviews';
  const observed = showResult && result?.status === 'observed' ? result.result : null;
  const available = observed?.status === 'available' ? observed : null;
  const sources = available?.sources.length ? available : null;
  const withdrawObservedResult = (source: AiTaskModelObservationDraft) => {
    const observed = latest.current.result;
    // A source refusal can outlast the pane. It still applies to this exact
    // result and Task basis, without withdrawing a newer result's authority.
    if (!active() || liveHost.current !== host || scope.current.basisKey !== basisKey
      || observed && (observed.status !== 'observed' || observed.result.taskId !== source.taskId
        || observed.result.runId !== source.runId || observed.result.resultId !== source.resultId)) return;
    request.current?.abort(); request.current = null;
    host?.port.suspend(); host?.inputReview.clear();
    setResultDisclosure(null);
    publish({ ...emptyView(owner, basisKey), error: true });
    setReviewSection(null); setRequestedProposal(null);
    scope.current.onResultChange?.(null, taskSnapshot);
  };
  const showEmbeddedText = embedded && paneView === 'results';
  const resultSection = useRef<HTMLElement>(null);
  const disclosure = useRef<HTMLDetailsElement>(null), disclosedRequest = useRef<typeof inspectResult>(undefined);
  const sourceSection = useRef<HTMLDivElement>(null), modelSection = useRef<HTMLDivElement>(null);
  const focusedNavigation = useRef<typeof resultNavigation>(null);
  const inputSection = useRef<HTMLElement>(null), approvalSection = useRef<HTMLElement>(null);
  const inputEditor = useRef<TaskClarificationHandle>(null);
  useImperativeHandle(ref, () => ({
    focusInput(origin, target) {
      const section = inputSection.current;
      if (readOnly || !reviewing() || !presentation.current.inputShown || !section?.isConnected
        || section.closest('[hidden], [inert]') || !origin.isConnected || section.ownerDocument !== origin.ownerDocument) return;
      const focused = section.ownerDocument.activeElement;
      if (focused !== origin && focused !== section.ownerDocument.body) return;
      if (target && inputEditor.current?.focusField(origin, target)) return;
      section.focus({ preventScroll: true }); section.scrollIntoView({ block: 'nearest' });
    },
  }));
  const focusedReview = useRef<typeof reviewNavigation>(null), liveReviewNavigation = useRef(reviewNavigation);
  liveReviewNavigation.current = reviewNavigation;
  useEffect(() => {
    if (!reviewNavigation || focusedReview.current === reviewNavigation || readOnly || !reviewing() || !taskSnapshot
      || turn.material !== 'retained' || 'creation' in turn || turn.task?.taskId !== reviewNavigation.taskId
      || conversationId !== reviewNavigation.conversationId || turn.admissionKey !== reviewNavigation.admissionKey
      || turn.turnId !== reviewNavigation.turnId || basisKey !== reviewNavigation.observationKey
      || taskSnapshot.taskId !== turn.task.taskId || taskSnapshot.sceneCode !== turn.capabilityCode
      || taskSnapshot.sceneVersion !== turn.capabilityVersion) return;
    const section = reviewNavigation.section === 'input' ? inputSection.current : approvalSection.current;
    if (!section) return;
    const request = requestAnimationFrame(() => {
      // A task watermark or any intervening interaction cancels delayed focus.
      // Focusing an editor neither reads material nor restores an approval.
      if (!section.isConnected || !reviewing() || liveReviewNavigation.current !== reviewNavigation
        || scope.current.basisKey !== reviewNavigation.observationKey) return;
      focusedReview.current = reviewNavigation;
      const focused = section.ownerDocument.activeElement;
      if (focused === reviewNavigation.origin || focused === section.ownerDocument.body) {
        section.focus({ preventScroll: true }); section.scrollIntoView({ block: 'nearest' });
      }
    });
    return () => cancelAnimationFrame(request);
  }, [reviewNavigation, readOnly, taskSnapshot, owner, basisKey, paneView, presentationVisible, allowed]);
  useLayoutEffect(() => {
    // A reread removes the old body, not the user's choice to expand this
    // result. A different result or a definitive unavailable response resets it.
    setResultDisclosure(previous => previous?.owner === owner && (!result || result.status === 'observed'
      && result.result.status === 'available' && previous.runId === result.result.runId && previous.resultId === result.result.resultId)
      ? previous : null);
  }, [owner, result]);
  const resultOpen = !!available && resultDisclosure?.owner === owner
    && resultDisclosure.runId === available.runId && resultDisclosure.resultId === available.resultId && resultDisclosure.open;
  useLayoutEffect(() => {
    const section = resultSection.current, detail = disclosure.current;
    if (!section || !observed || !showEmbeddedText || !inspectResult || disclosedRequest.current === inspectResult || !displaying()
      || observed.runId !== inspectResult.reference.runId || observed.resultId !== inspectResult.reference.resultId) return;
    disclosedRequest.current = inspectResult;
    if (available && detail) {
      setResultDisclosure({ owner, runId: available.runId, resultId: available.resultId, open: true });
      detail.open = true;
    }
    const focused = section.ownerDocument.activeElement;
    if (inspectResult.origin && (focused === inspectResult.origin || focused === section.ownerDocument.body)) {
      const target = detail?.querySelector('summary') ?? section;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'nearest' });
    }
  }, [inspectResult, showEmbeddedText, observed, available, allowed]);
  useEffect(() => {
    if (!resultNavigation || focusedNavigation.current === resultNavigation || !displaying()) return;
    const toSources = resultNavigation.section === 'sources';
    const section = toSources ? sourceSection.current : modelSection.current;
    const value = toSources ? sources : !readOnly && !busy && host ? available : null;
    if (!section || !value || value.taskId !== resultNavigation.taskId || value.runId !== resultNavigation.runId
      || value.resultId !== resultNavigation.resultId) return;
    // The shell records return focus and focuses its first control on open.
    // Move on to the verified result only if the user is still at that entry.
    const frame = requestAnimationFrame(() => {
      if (!section.isConnected || !displaying() || originalResult()?.result !== value) return;
      focusedNavigation.current = resultNavigation;
      const focused = section.ownerDocument.activeElement;
      const entry = resultNavigation.opening
        ? section.closest('[role="dialog"], [role="complementary"]')?.querySelector('button, a[href], [tabindex="0"]') : undefined;
      if (focused === resultNavigation.origin || focused === section.ownerDocument.body || focused === entry) {
        section.focus({ preventScroll: true });
        section.scrollIntoView({ block: 'nearest' });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [resultNavigation, sources, available, readOnly, busy, host, allowed]);
  if (!allowed) return null;
  return <section ref={resultSection} tabIndex={showEmbeddedText ? -1 : undefined} aria-label={t('原轮次模型结果')} aria-busy={busy}>
    {!embedded && <p>{safeDisplayText(turn.turnId, 191)}</p>}
    {(!embedded || error) && <ActionButton label={t(result ? '重读原模型结果' : '读取原模型结果')} disabled={busy || !active()} onAction={() => read()} />}
    {error && <Alert type="warning" title={t('原结果当前不可读取，旧正文已清除；不自动重试或重新生成。')} />}
    {result && showResult && <>
      {!embedded && <p className={styles.help}>{t('模型文本不证明业务已完成；本次只读，不启动模型或业务。')}</p>}
      {result.status === 'observed' && <TaskModelSummary result={result.result} details={readOnly} />}
      {available?.text && <div className="panel-toolbar"><ConversationModelCopy identity={owner} result={available}
        current={() => displaying() && originalResult()?.result === available}
        read={async (signal, check) => {
          const value = await loadOriginalResult(undefined, signal, check);
          if (value.status !== 'observed') throw Error('AI_REVISION_CONFLICT');
          return value.result;
        }} onUnavailable={error => {
          if (conversationReadAccessDenied(error)) deny();
          else if (conversationReceiptUnavailable(error)) withdrawObservedResult(available);
        }} /></div>}
      {result.status === 'material_erased' ? <p>{t('原输入已清理，不恢复正文或执行权限。')}</p>
        : result.status === 'no_task_observed' ? <p>{t('未观察到任务关联，不推断模型未调用。')}</p>
          : result.status === 'no_unique_result' ? <p>{t('该原轮次没有唯一可定位结果，不猜测其他轮次或补造答案。')}</p>
            : available ? (showEmbeddedText ? <details ref={disclosure} key={JSON.stringify([available.runId, available.resultId])}
                open={resultOpen} onToggle={event => {
                  // Queued toggle events from a withdrawn or replaced body do
                  // not overwrite the current result's presentation choice.
                  if (event.currentTarget !== disclosure.current || !displaying() || originalResult()?.result !== available) return;
                  const open = event.currentTarget.open;
                  setResultDisclosure(previous => previous?.owner === owner && previous.runId === available.runId
                    && previous.resultId === available.resultId && previous.open === open ? previous
                    : { owner, runId: available.runId, resultId: available.resultId, open });
                }}>
                <summary>{t('查看原模型结果')}</summary>
                <p className="muted">{t('原运行')} · {safeDisplayText(available.runId, 191)} · {t('原结果')} · {safeDisplayText(available.resultId, 191)}</p>
                <p className="muted">{t('观察时间')} · {formatTimestamp(available.observedAt).value}</p>
                <ModelText text={available.text!.value} />
              </details> : !embedded && <VisibleObservationBoundary kind="text"
                reference={{ taskId: available.taskId, runId: available.runId, source: { kind: 'model_result', resultId: available.resultId } }}
                ready={available.text!.value.trim().length > 0 && active()}><ModelText text={available.text!.value} /></VisibleObservationBoundary>)
              : result.status === 'observed' && <p>{t(result.result.status === 'stale' ? '事实已变化，旧正文不显示，请回原业务页核对。'
                : result.result.status === 'unknown' ? '结果待核对，不自动重试。' : '原步骤失败，未产生可展示答案。')}</p>}
    </>}
    {sources && <div ref={sourceSection} tabIndex={-1} role="group" aria-label={t('原结果依据')}>
      <ConversationResultSources result={sources} current={() => displaying() && originalResult()?.result === sources}
        onUnavailable={() => withdrawObservedResult(sources)} />
    </div>}
    {host && turn.task && tenantId && workspaceId && <TaskWorkbenchModelControlProvider value={controlHost}>
      <div ref={modelSection} tabIndex={-1} role="group" aria-label={t('原模型操作与展示')}
        hidden={paneView === 'reviews'} inert={paneView === 'reviews'}>
      <TaskWorkbenchDisplay identity={owner} expected={{ tenantId, workspaceId, taskId: turn.task.taskId,
        runId: display?.runId ?? turn.task.runId, ...(display ? { resultId: display.resultId } : {}) }}
        embedded={embedded && paneView === undefined} autoRead={autoRead && showResult} readOnly={readOnly || !showResult}
        port={host.port} enabled={presentationVisible && paneView !== 'reviews' && !busy && originalResult() !== null}
        current={() => active() && generation.current === renderGeneration} />
      </div>
      <div hidden={paneView === 'results'} inert={paneView === 'results'}>
      {!readOnly && <section ref={inputSection} tabIndex={-1} aria-label={t('补充信息')} hidden={!inputShown} inert={!inputShown}>
        <TaskClarification ref={inputEditor} key={`input:${owner}`} taskId={turn.task.taskId} identity={reviewIdentity} observationKey={basisKey}
          visibleConversation={{ conversationId, turnId: turn.turnId }}
          current={() => reviewing() && presentation.current.inputShown} onAccessDenied={deny}
          onReceiptChange={onAnswerReceipt}
          candidateReview={host.reviewCurrent() ? reviewState.review : null}
          onCandidateReviewed={status => { if (status === 'adopted') host.inputReview.clear(); }} />
      </section>}
      {!readOnly && turn.quoteDeliverable !== 'saved_quote' && <section ref={approvalSection} tabIndex={-1} aria-label={t('人工确认')} hidden={!approvalShown} inert={!approvalShown}>
        {turn.capabilityCode === 'quote_clarification' ? <TaskQuoteReprepare key={`approval:${owner}`}
            taskId={turn.task.taskId} identity={reviewIdentity} observationKey={basisKey}
            current={() => reviewing() && presentation.current.approvalShown} onAccessDenied={deny}
            requestedProposal={requestedProposal ?? undefined} parameterReview={host.reviewCurrent() ? reviewState.parameters : null}
            revalidateParameters={host.revalidateParameters} onParameterReviewed={status => { if (status === 'adopted') host.inputReview.clear(); }} />
            : <TaskHumanApproval key={`approval:${owner}`} taskId={turn.task.taskId} identity={reviewIdentity}
              observationKey={basisKey} current={() => reviewing() && presentation.current.approvalShown}
              onAccessDenied={deny} requestedProposal={requestedProposal ?? undefined} />}
      </section>}
      </div>
    </TaskWorkbenchModelControlProvider>}
  </section>;
});
