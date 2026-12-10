/** Home delivery previews retain only the state of original, authorized
 * observations. The original task remains the entry for bodies and receipts. */
import { AI_TASK_DELIVERY_WINDOW, isAiTaskMetadataPage, projectAiTaskPreviewMetadata, type AiTaskDeliveryItem,
  type AiTaskDeliveryKind, type AiTaskDeliverySource, type AiTaskStatusDraft } from '@rental-os/platform-contracts';
import { readTaskCenterDetail, taskCenterSnapshotKey, validateTaskCenterSnapshot } from '@rental-os/rental-legacy-ai-admin/source/ai-native/task-center-reader';
import type { createRentalAssistantContext } from './host';

type Api = ReturnType<typeof createRentalAssistantContext>['aiTaskCenterApi'];
type Task = AiTaskDeliveryItem['task'];
const deliveryCandidates: readonly AiTaskStatusDraft[] = ['succeeded', 'partially_succeeded', 'waiting_confirmation', 'waiting_external', 'failed'];
const modelScenes = ['order_explanation', 'opening_diagnosis', 'quote_clarification'];
const receiptScenes = ['opening_diagnosis', 'quote_clarification'];
const unavailable = () => Error('AI_RESOURCE_UNAVAILABLE');
const sameRevision = (task: Task, observed: Pick<Task, 'taskId' | 'revision' | 'status' | 'sceneCode' | 'sceneVersion'>) =>
  task.taskId === observed.taskId && task.revision === observed.revision && task.status === observed.status
  && task.sceneCode === observed.sceneCode && task.sceneVersion === observed.sceneVersion;

async function readOriginalReceiptDelivery(api: Api, task: Task, signal: AbortSignal, check: () => void) {
  // The Task timeline needs events permission. Receipts have their own original
  // locator and business reader; a failed timeline cannot withhold that proof.
  const readLocators = async () => {
    check();
    const result = await api.businessLocators(task.taskId, signal);
    check();
    if (result.taskRevision !== task.revision) throw Error('AI_REVISION_CONFLICT');
    return result;
  };
  const before = await readLocators();
  // The home preview does not pick one of several receipts. The original Task
  // detail exposes its bounded set of exact receipt references on demand.
  if (before.steps.length !== 1) return { incomplete: before.incomplete || before.steps.length > 1 };
  const { runId, stepId } = before.steps[0];
  const receipt = await api.business({ taskId: task.taskId, runId, stepId }, signal);
  check();
  if (receipt?.taskId !== task.taskId || receipt.runId !== runId || receipt.stepId !== stepId
    || receipt.execution !== 'read_only_no_start_no_reconnect_side_effect' || receipt.payment !== 'not_inferred'
    || receipt.fulfillment !== 'not_inferred' || !['order', 'settings'].includes(receipt.kind)
    || !Number.isFinite(Date.parse(receipt.observedAt))) throw unavailable();
  let kind: AiTaskDeliveryKind | undefined;
  if (receipt.status === 'committed') {
    const exact = receipt.kind === 'order' ? [receipt.order?.id, receipt.order?.quoteId, receipt.order?.status]
      .every(value => typeof value === 'string' && value.length > 0 && value.length <= 191)
      : Number.isSafeInteger(receipt.receipt?.resultRevision) && receipt.receipt.resultRevision > 0
        && Number.isFinite(Date.parse(receipt.receipt.committedAt));
    if (!exact) throw unavailable();
    kind = 'original_core_receipt';
  } else if (receipt.status === 'unknown' && receipt.retryable === false) kind = 'unresolved';
  else if (receipt.status !== 'not_observed' || receipt.retryable !== false) throw unavailable();
  const after = await readLocators();
  const step = after.steps[0], original = before.steps[0];
  if (after.steps.length !== 1 || step.runId !== original.runId || step.stepId !== original.stepId
    || step.sequence !== original.sequence || step.revision !== original.revision || step.status !== original.status)
    throw Error('AI_REVISION_CONFLICT');
  return { incomplete: before.incomplete || after.incomplete, kind, observedAt: receipt.observedAt };
}

async function readDelivery(api: Api, task: Task, signal: AbortSignal, current: () => boolean, check: () => void) {
  const observations = new Map<AiTaskDeliveryKind, string>();
  let incomplete = false;
  const observe = async (operation: () => Promise<void>) => {
    check();
    try { await operation(); }
    catch {
      check();
      // Model/verification/receipt ACLs can be narrower than the Task's. Keep
      // independently verified observations. The final list rechecks Task ACL.
      incomplete = true;
    }
  };
  if (modelScenes.includes(task.sceneCode)) await observe(async () => {
    const snapshot = validateTaskCenterSnapshot(await api.snapshot(task.taskId, signal), task.taskId);
    check();
    if (!sameRevision(task, snapshot)) throw Error('AI_REVISION_CONFLICT');
    const staged = new Map<AiTaskDeliveryKind, string>();
    const add = (kind: AiTaskDeliveryKind, observedAt: string) => {
      if (!Number.isFinite(Date.parse(observedAt))) throw unavailable();
      staged.set(kind, observedAt);
    };
    if (task.sceneCode === 'quote_clarification') await observe(async () => {
      const report = await api.verification(task.taskId, signal);
      check();
      if (!sameRevision(task, report.plans.task) || report.plans.task.cursor !== snapshot.cursor) throw Error('AI_REVISION_CONFLICT');
      for (const criterion of report.criteria) {
        if (criterion.state === 'unknown') add('unresolved', report.observedAt);
        if (criterion.state !== 'verified') continue;
        if (criterion.evidence?.kind === 'source_revalidated_result') add('original_model_output', report.observedAt);
        if (criterion.evidence?.kind === 'original_input_core_receipt') add('original_saved_output', report.observedAt);
        if (criterion.evidence?.kind === 'original_core_receipt') add('original_core_receipt', report.observedAt);
      }
    });
    if (!staged.has('original_model_output') && snapshot.steps.some(step => step.resultId)) await observe(async () => {
      const { snapshot: latest, result } = await readTaskCenterDetail(api, task.taskId, signal, current);
      check();
      if (taskCenterSnapshotKey(latest) !== taskCenterSnapshotKey(snapshot)) throw Error('AI_REVISION_CONFLICT');
      if (result?.status === 'available' && result.text?.value.trim()) add('original_model_output', result.observedAt);
      if (result?.status === 'unknown') add('unresolved', result.observedAt);
    });
    if (staged.size) {
      const latest = validateTaskCenterSnapshot(await api.snapshot(task.taskId, signal), task.taskId);
      check();
      if (taskCenterSnapshotKey(latest) !== taskCenterSnapshotKey(snapshot)) throw Error('AI_REVISION_CONFLICT');
      for (const [kind, observedAt] of staged) observations.set(kind, observedAt);
    }
  });
  if (receiptScenes.includes(task.sceneCode) && !observations.has('original_core_receipt')) await observe(async () => {
    const receipt = await readOriginalReceiptDelivery(api, task, signal, check);
    if (receipt.incomplete) incomplete = true;
    if (receipt.kind && receipt.observedAt) observations.set(receipt.kind, receipt.observedAt);
  });
  check();
  return { task, observations: [...observations].map(([kind, observedAt]) => ({ kind, observedAt })), incomplete };
}

export function createRentalTaskDeliveries(api: Api,
  verifiedSubject: (signal: AbortSignal, current: () => boolean) => string): AiTaskDeliverySource {
  return { async readDeliveries(signal, current) {
    const subject = verifiedSubject(signal, current);
    const check = () => { if (verifiedSubject(signal, current) !== subject) throw Error('AI_SCOPE_CHANGED'); };
    const command = { limit: AI_TASK_DELIVERY_WINDOW, initiatorId: subject, statuses: deliveryCandidates };
    const page = await api.list(command, signal);
    check();
    if (!isAiTaskMetadataPage(page, command)) throw unavailable();
    const reads = await Promise.allSettled(page.items.map(task => readDelivery(api, task, signal, current, check)));
    check();
    const candidates: AiTaskDeliveryItem[] = [];
    let incomplete = false;
    for (const read of reads) {
      if (read.status === 'rejected') {
        // A denied snapshot or linked result cannot remove another task's
        // authorized observations. Metadata is rechecked for every candidate
        // below; a revoked original Task still fails that authoritative read.
        incomplete = true;
      } else {
        const { incomplete: partial, ...item } = read.value;
        if (partial) incomplete = true;
        if (item.observations.length) candidates.push(item);
      }
    }
    // Recheck the same original window, including its authorized lookahead.
    // A taskIds-only read cannot establish the preview's "more" indication.
    const fresh = await api.list(command, signal);
    check();
    if (!isAiTaskMetadataPage(fresh, command)) throw unavailable();
    const { nextCursor, ...projected } = projectAiTaskPreviewMetadata(candidates, page, fresh);
    return { ...projected, incomplete: incomplete || projected.incomplete, hasMore: nextCursor !== null };
  } };
}
