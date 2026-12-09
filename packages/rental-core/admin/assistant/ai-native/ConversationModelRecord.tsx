/** Explicit reads of saved model results and diagnosed failures for one
 * admitted Task. The snapshot supplies lookup references and a read fence. */
import { useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { AI_CONVERSATION_DRAFT_VERSION, AI_TASK_DRAFT_VERSION, validateAiConversationAdmissionDraft,
  type AiConversationTurnObservationDraft, type AiTaskModelObservationDraft, type AiTaskSnapshotDraft } from '@rental-os/shared';
import { isAiGatewayModelObservation } from '@rental-os/platform-contracts/ai-gateway';
import { ActionButton, Alert, Select } from '@rental-os/platform-admin/ui';
import { ModelText } from '@rental-os/rental-legacy-ai-admin/source/ai-native/ModelText';
import { formatTimestamp } from '@rental-os/rental-legacy-ai-admin/source/ai-native/formatters';
import { useAiManagementLocale } from '@rental-os/rental-legacy-ai-admin/source/ai-native/management-locale';
import { safeDisplayText } from '@rental-os/rental-legacy-ai-admin/source/ai-native/safe-display';
import { taskCenterSnapshotKey, validateTaskCenterSnapshot } from '@rental-os/rental-legacy-ai-admin/source/ai-native/task-center-reader';
import { displaySame } from '@rental-os/rental-legacy-ai-admin/source/ai-native/workbench-display-host';
import { validateTaskRuntimeObservation } from '../../task-center/TaskUsageObservation';
import { TaskModelSummary } from '../ai-operator/TaskModelSummary';
import { useRentalAssistant } from '../host';
import { conversationReadAccessDenied, conversationReceiptUnavailable } from './conversation-read-errors';
import { ConversationResultSources } from './ConversationResultSources';
import { ConversationModelCopy } from './ConversationModelCopy';

export type SavedResult = { runId: string; resultId: string };
export type ConversationModelRecordHandle = { readResult(reference: SavedResult, current?: () => boolean): Promise<void> };
type Result = AiTaskModelObservationDraft;
type Fault = { runId: string; stepId: string; description: [string, string]; budgetDenied: boolean };
type View<T> = { owner: string; material: T | null; busy: boolean; error: boolean };
const emptyView = <T,>(owner: string): View<T> => ({ owner, material: null, busy: false, error: false });
const resultKey = ({ runId, resultId }: SavedResult) => JSON.stringify([runId, resultId]);
const resultStatuses: Record<Result['status'], [string, string]> = {
  available: ['原模型结果可读', 'Original model result available'],
  stale: ['原来源已变化，旧正文不可读', 'The source changed and its prior content is unavailable'],
  unknown: ['原调用结果待核对', 'Original call outcome is unknown'],
  failed: ['原步骤失败，没有可展示的答案', 'The original step failed without a readable answer'],
};
const faultLabels = new Map<string, [string, string]>([
  ['AI_BUDGET_EXCEEDED', ['模型预算不足', 'Model budget exhausted']],
  ['AI_PROVIDER_UNAVAILABLE', ['模型服务无法提供本次调用', 'The model service was unavailable for this call']],
  ['AI_DISABLED', ['本次模型调用已停用', 'Model calls were disabled']],
]);

/** The two optional read ports share an Admission/Task check, but each
 * owns its response and cancellation. A private source refusal stays local. */
function useOriginalModelRead<T>(owner: string, selectionOwner: string, visible: boolean, session: AbortSignal,
  current: () => boolean, onAccessDenied: () => void) {
  const scope = useRef({ owner, selectionOwner, visible, session, current, onAccessDenied });
  scope.current = { owner, selectionOwner, visible, session, current, onAccessDenied };
  const flight = useRef<AbortController | null>(null), mounted = useRef(false);
  const [view, setView] = useState(() => emptyView<T>(owner));
  const liveView = useRef(view); liveView.current = view;
  const owns = () => mounted.current && scope.current.selectionOwner === selectionOwner && scope.current.session === session && !session.aborted;
  const active = () => owns() && scope.current.owner === owner && scope.current.visible && !document.hidden && scope.current.current();
  const abort = () => { flight.current?.abort(); flight.current = null; };
  const reset = () => { abort(); setView(emptyView<T>(owner)); };
  useLayoutEffect(() => {
    mounted.current = true; reset();
    if (visible) {
      session.addEventListener('abort', reset);
      document.addEventListener('visibilitychange', reset);
    }
    return () => {
      mounted.current = false; abort();
      session.removeEventListener('abort', reset);
      document.removeEventListener('visibilitychange', reset);
    };
  }, [owner, visible, session]);
  const read = async (verify: (signal: AbortSignal, check: () => void) => Promise<void>, load: (signal: AbortSignal) => Promise<T>,
    readCurrent = () => true) => {
    if (!active() || flight.current || !readCurrent()) throw Error('AI_SCOPE_CHANGED');
    const controller = new AbortController(); flight.current = controller;
    const signal = AbortSignal.any([controller.signal, session]);
    const ownsRead = () => flight.current === controller && !signal.aborted && active() && readCurrent();
    const check = () => { if (!ownsRead()) throw Error('AI_SCOPE_CHANGED'); };
    setView({ ...emptyView<T>(owner), busy: true });
    let checkingTask = true;
    try {
      await verify(signal, check); check(); checkingTask = false;
      const material = await load(signal); check();
      checkingTask = true; await verify(signal, check); check();
      setView({ ...emptyView<T>(owner), material });
    } catch (error) {
      const reading = ownsRead();
      // A refusal from the original Admission or Task still withdraws the
      // same turn after a collapse or snapshot update. Private model reads stay local.
      if (checkingTask && owns() && conversationReadAccessDenied(error, reading)) {
        abort(); setView({ ...emptyView<T>(scope.current.owner), error: true });
        scope.current.onAccessDenied();
      } else if (reading) setView({ ...emptyView<T>(owner), error: true });
      else if (owns() && scope.current.owner === owner && flight.current === controller) setView(emptyView<T>(owner));
      throw error;
    } finally { if (flight.current === controller) flight.current = null; }
  };
  const hasMaterial = (value: T) => active() && liveView.current.owner === owner && liveView.current.material === value;
  return {
    ...(view.owner === owner && active() ? view : emptyView<T>(owner)),
    read, hasMaterial, reading: () => flight.current !== null,
    clear() { if (active()) reset(); },
    unavailable(value: T) { if (hasMaterial(value)) setView({ ...emptyView<T>(owner), error: true }); },
  };
}

function readResultSources(value: AiTaskModelObservationDraft): Result['sources'] {
  if (!Array.isArray(value.sources) || value.sources.length > 9 || value.status !== 'available' && value.sources.length !== 0)
    throw Error('AI_RESOURCE_UNAVAILABLE');
  const keys = new Set<string>();
  return value.sources.map(source => {
    if (!source || source.kind !== 'order' && source.kind !== 'knowledge' || !Number.isSafeInteger(source.index)
      || source.index < 0 || source.index > (source.kind === 'order' ? 4 : 3)
      || typeof source.referenceHash !== 'string' || !/^[a-f0-9]{64}$/u.test(source.referenceHash)) throw Error('AI_RESOURCE_UNAVAILABLE');
    const { kind, index, referenceHash } = source, key = `${kind}:${index}`;
    if (keys.has(key)) throw Error('AI_RESOURCE_UNAVAILABLE');
    keys.add(key);
    return { kind, index, referenceHash };
  });
}

export function ConversationModelRecord({ identity, conversationId, turn, snapshot, currentResult, focusResult, selectedResult, onSelectedResultChange,
  visible, presentationVisible = visible, current, onAccessDenied, onAdmissionChanged, ref }: {
  identity: string; conversationId: string; turn: AiConversationTurnObservationDraft; snapshot: AiTaskSnapshotDraft;
  currentResult?: SavedResult; focusResult?: { reference: SavedResult; origin: Element | null; current?(): boolean };
  /** Optional lookup-only selection retained by a historical page. It cannot
   * supply material or bypass the current snapshot's registration check. */
  selectedResult?: SavedResult | null; onSelectedResultChange?(reference: SavedResult): void;
  visible: boolean; presentationVisible?: boolean; current(): boolean; onAccessDenied(): void; onAdmissionChanged(): void;
  ref?: Ref<ConversationModelRecordHandle>;
}) {
  const { aiConversationsApi, aiTaskCenterApi, currentSessionSignal, currentSessionEpoch } = useRentalAssistant();
  const { locale, t } = useAiManagementLocale();
  const label = (zh: string, en: string) => locale === 'en-US' ? en : t(zh);
  const taskId = turn.task?.taskId, basis = taskCenterSnapshotKey(snapshot);
  const epoch = currentSessionEpoch(), currentResultKey = currentResult && resultKey(currentResult);
  const selectionOwner = JSON.stringify([identity, conversationId, turn.admissionKey, turn.turnId, turn.capabilityCode,
    turn.capabilityVersion, taskId, turn.task?.runId, turn.requestHash, turn.original, turn.material, epoch]);
  const owner = JSON.stringify([selectionOwner, turn, basis]), session = currentSessionSignal();
  const admissionScope = useRef({ owner, onAdmissionChanged });
  admissionScope.current = { owner, onAdmissionChanged };
  const [selectedKey, selectResult] = useState('');
  const matchesTurn = turn.material === 'retained' && taskId === snapshot.taskId
    && turn.capabilityCode === snapshot.sceneCode && turn.capabilityVersion === snapshot.sceneVersion;
  const active = () => matchesTurn && currentSessionEpoch() === epoch && current();
  const results = useOriginalModelRead<Result>(JSON.stringify([owner, currentResultKey]), selectionOwner, visible, session, active, onAccessDenied);
  const diagnosis = useOriginalModelRead<Fault[]>(owner, selectionOwner, visible && presentationVisible, session, active, onAccessDenied);
  // A visible plan can request an exact result through the ref, without
  // mounting hidden source controls. Leaving the record withdraws its old body.
  useLayoutEffect(() => { if (!presentationVisible) results.clear(); }, [presentationVisible]);
  useLayoutEffect(() => { selectResult(''); }, [selectionOwner]);

  const models = snapshot.steps.filter(step => step.kind === 'model');
  const failed = models.filter(step => step.status === 'failed' || step.status === 'unknown');
  const saved = new Map<string, SavedResult>();
  for (const step of models) if (step.resultId) {
    const record = { runId: step.runId, resultId: step.resultId };
    const key = resultKey(record);
    if (key !== currentResultKey) saved.set(key, record);
  }

  const verifyTask = async (signal: AbortSignal, check: () => void) => {
    if (!taskId) throw Error('AI_SCOPE_CHANGED');
    check();
    const query = { draftVersion: AI_CONVERSATION_DRAFT_VERSION, conversationId, admissionKey: turn.admissionKey };
    const value = await aiConversationsApi.admission(query, signal);
    const verified = validateAiConversationAdmissionDraft(value, query);
    if (verified && !displaySame(value.result, turn)) {
      if (!session.aborted && currentSessionSignal() === session && admissionScope.current.owner === owner)
        admissionScope.current.onAdmissionChanged();
      throw Error('AI_REVISION_CONFLICT');
    }
    check();
    if (!verified) throw Error('AI_REVISION_CONFLICT');
    const latest = validateTaskCenterSnapshot(await aiTaskCenterApi.snapshot(taskId, signal), taskId); check();
    if (taskCenterSnapshotKey(latest) !== basis) throw Error('AI_REVISION_CONFLICT');
  };
  const loadResult = async (reference: SavedResult, signal: AbortSignal): Promise<Result> => {
    const key = resultKey(reference);
    if (!taskId || !active() || !saved.has(key)) throw Error('AI_SCOPE_CHANGED');
    const steps = models.filter(step => step.runId === reference.runId && step.resultId === reference.resultId);
    if (steps.length !== 1) throw Error('AI_RESOURCE_UNAVAILABLE');
    const value = await aiTaskCenterApi.result(taskId, reference.resultId, signal);
    if (!value || value.contractVersion !== AI_TASK_DRAFT_VERSION || value.taskId !== taskId || value.sceneCode !== turn.capabilityCode
      || value.runId !== reference.runId || value.resultId !== reference.resultId
      || value.execution !== 'read_only_no_start_no_reconnect_side_effect' || value.businessExecution !== 'not_inferred_from_model_result'
      || !['available', 'stale', 'unknown', 'failed'].includes(value.status) || !formatTimestamp(value.observedAt).available
      || (value.status === 'available' ? !value.text || value.text.trust !== 'unverified_model_text_not_execution_evidence'
        || typeof value.text.value !== 'string' || new TextEncoder().encode(value.text.value).byteLength > 131072 : value.text !== null))
      throw Error('AI_RESOURCE_UNAVAILABLE');
    const { contractVersion, runId, resultId, sceneCode, status, text, model, observedAt, businessExecution, execution } = value;
    if (model !== undefined && (!isAiGatewayModelObservation(model) || model.state === 'observed'
      && (model.runId !== runId || model.stepId !== steps[0].stepId || status === 'available' && model.resultStatus !== 'completed')))
      throw Error('AI_RESOURCE_UNAVAILABLE');
    return { contractVersion, taskId, runId, resultId, sceneCode, status, text, sources: readResultSources(value),
      ...(model ? { model } : {}), observedAt, businessExecution, execution };
  };
  const readResult = async (reference: SavedResult, readCurrent = () => true) => {
    const key = resultKey(reference);
    if (!taskId || !active() || !readCurrent() || results.reading() || !saved.has(key)) throw Error('AI_SCOPE_CHANGED');
    selectResult(key);
    onSelectedResultChange?.(reference);
    return results.read(verifyTask, signal => loadResult(reference, signal), readCurrent);
  };
  const readFailures = () => {
    if (!taskId || !failed.length) return Promise.reject(Error('AI_SCOPE_CHANGED'));
    return diagnosis.read(verifyTask, async signal => {
      const report = validateTaskRuntimeObservation(await aiTaskCenterApi.performance(taskId, signal), taskId);
      if (report.task.sceneCode !== snapshot.sceneCode || report.task.sceneVersion !== snapshot.sceneVersion
        || report.task.revision !== snapshot.revision || report.task.status !== snapshot.status
        || report.faults && report.faults.events.taskTimeline.taskCursor !== snapshot.cursor) throw Error('AI_REVISION_CONFLICT');
      const faults = report.faults?.worker.faults.items ?? [], denials = report.budgetAdmission?.denials ?? [];
      return failed.map(step => {
        const row = faults.find(item => item.runId === step.runId && item.stepId === step.stepId
          && item.revision === step.revision && item.status === step.status);
        const budgetDenied = denials.some(item => item.runId === step.runId && item.stepId === step.stepId);
        const description: [string, string] = step.status === 'unknown' ? ['原调用结果待核对', 'Original call outcome is unknown']
          : (row?.errorCode ? faultLabels.get(row.errorCode) : undefined) ?? ['原步骤失败，具体原因未核实', 'The original step failed; the reason is unverified'];
        return { runId: step.runId, stepId: step.stepId, description, budgetDenied };
      });
    });
  };
  useImperativeHandle(ref, () => ({ readResult }));
  const material = results.material;
  const selectionKey = selectedResult === undefined ? selectedKey : selectedResult ? resultKey(selectedResult) : '';
  const selected = saved.get(selectionKey);
  const resultPanel = useRef<HTMLDivElement>(null), focusedResult = useRef<typeof focusResult>(undefined);
  useLayoutEffect(() => {
    if (!presentationVisible || !focusResult?.origin || focusedResult.current === focusResult || focusResult.current?.() === false || !material
      || resultKey(material) !== resultKey(focusResult.reference)) return;
    const frame = requestAnimationFrame(() => {
      const panel = resultPanel.current;
      if (!panel?.isConnected || !results.hasMaterial(material) || focusResult.current?.() === false) return;
      focusedResult.current = focusResult;
      const focused = panel.ownerDocument.activeElement;
      if (focused === focusResult.origin || focused === panel.ownerDocument.body) {
        panel.focus({ preventScroll: true });
        panel.scrollIntoView({ block: 'nearest' });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [focusResult, material, presentationVisible]);

  if (!visible || !presentationVisible || !matchesTurn || (!saved.size && !failed.length)) return null;
  const resultLabel = label('已登记的模型结果', 'Registered model results');
  return <section aria-label={label('原模型记录', 'Original model records')}>
    {saved.size > 0 && <div className="panel-toolbar" aria-busy={results.busy}>
      <Select aria-label={resultLabel} placeholder={resultLabel} value={selected ? selectionKey : undefined} disabled={results.busy}
        options={[...saved].map(([value, record]) => ({ value, label: safeDisplayText(record.resultId, 191) }))}
        onChange={key => {
          if (!active() || results.reading() || !saved.has(key)) return;
          selectResult(key);
          onSelectedResultChange?.(saved.get(key)!);
          results.clear();
        }} />
      <ActionButton variant="secondary" label={label('读取原结果', 'Read original result')} disabled={results.busy || !selected}
        successLabel={label('已读取原记录', 'Original record read')} onAction={() => selected ? readResult(selected) : Promise.reject(Error('AI_SCOPE_CHANGED'))} />
    </div>}
    {results.error && <Alert type="warning" title={label('所选原模型结果暂时不可读取。', 'The selected original model result could not be read.')} />}
    {material && <div ref={resultPanel} tabIndex={-1} role="group" aria-label={label('已保存的原模型结果', 'Saved original model result')}>
      <dl className="agent-original-record">
        <div><dt>{label('原运行与结果', 'Original run and result')}</dt>
          <dd>{safeDisplayText(material.runId, 191)} · {safeDisplayText(material.resultId, 191)}</dd></div>
        <div><dt>{label('观察时间', 'Observed at')}</dt><dd>{formatTimestamp(material.observedAt).value}</dd></div>
        <div><dt>{label('状态', 'Status')}</dt><dd>{label(...resultStatuses[material.status])}</dd></div>
      </dl>
      <TaskModelSummary result={material} details />
      {material.text && <ModelText text={material.text.value} />}
      {material.status === 'available' && material.text && <div className="panel-toolbar">
        <ConversationModelCopy identity={owner} result={material} current={() => presentationVisible && results.hasMaterial(material)}
          read={async (signal, check) => {
            let checkingTask = true;
            try {
              await verifyTask(signal, check); check(); checkingTask = false;
              const value = await loadResult(material, signal); check();
              checkingTask = true; await verifyTask(signal, check); check();
              return value;
            } catch (error) {
              if (checkingTask && active() && conversationReadAccessDenied(error, !signal.aborted && results.hasMaterial(material))) onAccessDenied();
              throw error;
            }
          }} onUnavailable={error => { if (conversationReceiptUnavailable(error)) results.unavailable(material); }} />
      </div>}
      <ConversationResultSources result={material} current={() => results.hasMaterial(material)}
        onUnavailable={() => results.unavailable(material)} />
    </div>}
    {failed.length > 0 && <section aria-label={label('原模型调用核对', 'Original model call verification')} aria-busy={diagnosis.busy}>
      <ActionButton variant="secondary" disabled={diagnosis.busy} onAction={readFailures}
        label={label('核对原模型调用原因', 'Check the original model call')} successLabel={label('已读取原诊断', 'Original diagnostics read')} />
      {diagnosis.error && <Alert type="warning" title={label('原调用原因暂不可核实。', 'The original call reason could not be verified.')} />}
      {diagnosis.material && <dl className="agent-original-record">{diagnosis.material.map(fault => <div key={fault.stepId}>
        <dt>{safeDisplayText(fault.runId, 191)} · {safeDisplayText(fault.stepId, 191)}</dt><dd>{label(...fault.description)}
          {fault.budgetDenied && <> · {label('该步骤有原预算拒绝记录', 'An original budget rejection was recorded for this step')}</>}</dd>
      </div>)}</dl>}
    </section>}
  </section>;
}
