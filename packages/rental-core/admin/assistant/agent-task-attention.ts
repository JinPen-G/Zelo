/** Adapts the owner's original TaskCenter observations to workbench locators.
 * Proposal and question bodies stay out of the returned page and its cache. */
import { AI_TASK_ATTENTION_PAGE_SIZE, isAiTaskMetadataPage, projectAiTaskAttentionItem, projectAiTaskPreviewMetadata, type AiTaskAttentionItem,
  type AiTaskAttentionSource, type AiTaskMetadataQueryDraft, type AiTaskStatusDraft } from '@rental-os/platform-contracts';
import { isAiTaskInputContractDraft, type AiTaskReviewQueryDraft } from '@rental-os/shared';
import { validateTaskCenterSnapshot } from '@rental-os/rental-legacy-ai-admin/source/ai-native/task-center-reader';
import type { createRentalAssistantContext } from './host';

type Original = AiTaskAttentionItem['original'];
type Task = AiTaskAttentionItem['task'];
type Api = ReturnType<typeof createRentalAssistantContext>['aiTaskCenterApi'];
type Observation = { original: Original; basis?: string };
type Candidate = { task: Task; observations: Observation[]; recheck(): Promise<Observation[]> };
// A committed unknown Step increments the Task revision without changing its
// status. The runner's later pause can be interrupted; running is therefore a
// candidate only, never itself evidence of an exception or a handoff request.
const statuses: readonly AiTaskStatusDraft[] = ['running', 'waiting_input', 'waiting_confirmation', 'waiting_external',
  'cancel_requested', 'partially_succeeded', 'failed'];
const id = (value: unknown) => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,35}$/u.test(value);
const revision = (value: number) => Number.isSafeInteger(value) && value > 0 && value <= 4294967295;
const unavailable = () => Error('AI_RESOURCE_UNAVAILABLE');
const sameTask = (old: Task, now: Task) => old.taskId === now.taskId && old.revision === now.revision && old.status === now.status
  && old.sceneCode === now.sceneCode && old.sceneVersion === now.sceneVersion && old.updatedAt === now.updatedAt
  && old.createdAt === now.createdAt && old.cancelRequestedAt === now.cancelRequestedAt;
const observationKey = ({ original, basis }: Observation) =>
  JSON.stringify([original.kind, original.id, original.revision, original.expiresAt, basis]);

async function observeInput(api: Api, task: Task, signal: AbortSignal, check: () => void): Promise<Observation | null> {
  // The original question has its own read policy; it needs no event access.
  check();
  const value = await api.input(task.taskId, signal);
  check();
  if (value?.taskId !== task.taskId || value.execution !== 'read_only_no_start_no_reconnect_side_effect') throw unavailable();
  if (value.input === null) return null;
  const input = value.input, expiration = Date.parse(input?.expiresAt ?? '');
  if (!input || !id(input.requestId) || !revision(input.revision) || !Number.isFinite(expiration)
    || !isAiTaskInputContractDraft(input.contract)) throw unavailable();
  // The workbench binds this absolute expiry to the server-authored metadata
  // checkedAt. Comparing it with this browser's wall clock can hide a still
  // current request when the client clock is ahead.
  return { original: { kind: 'input', id: input.requestId, revision: input.revision,
    expiresAt: new Date(expiration).toISOString() } };
}

async function observeApproval(api: Api, task: Task, target: AiTaskReviewQueryDraft, signal: AbortSignal,
  check: () => void): Promise<Observation | null> {
  check();
  const review = await api.review(target, signal);
  check();
  if (review?.taskId !== target.taskId || review.runId !== target.runId || review.stepId !== target.stepId || review.taskRevision !== task.revision
    || review.businessExecution !== 'not_attested' || !id(review.checkpointRef) || !['order', 'settings'].includes(review.kind)) throw unavailable();
  const proposal = review.review?.proposal;
  if (typeof proposal?.status !== 'string' || proposal.payload?.taskId !== task.taskId) throw unavailable();
  if (proposal.status !== 'pending_confirmation') return null;
  const { proposalId, revision: proposalRevision, expiresAt } = proposal.payload;
  const expiration = Math.min(Date.parse(expiresAt), review.kind === 'order' ? Date.parse(review.review.deterministic.quoteExpiresAt) : Infinity);
  if (!id(proposalId) || !revision(proposalRevision) || !Number.isFinite(expiration) || typeof proposal.payloadHash !== 'string') throw unavailable();
  // The checkpoint and reviewed payload stay private to this comparison.
  return { original: { kind: 'approval', id: proposalId, revision: proposalRevision,
    expiresAt: new Date(expiration).toISOString() }, basis: JSON.stringify([review.checkpointRef, review.kind, proposal.payloadHash]) };
}

async function observeCandidate(api: Api, task: Task, signal: AbortSignal, check: () => void): Promise<Candidate | null> {
  const candidate = async (recheck: Candidate['recheck']) => {
    const observations = await recheck();
    return observations.length ? { observations, task, recheck } : null;
  };
  const one = (read: () => Promise<Observation | null>) => candidate(async () => {
    const value = await read();
    return value ? [value] : [];
  });
  if (task.status === 'waiting_input') return one(() => observeInput(api, task, signal, check));
  const snapshot = async () => {
    check();
    const value = validateTaskCenterSnapshot(await api.snapshot(task.taskId, signal), task.taskId);
    check();
    if (!sameTask(task, value)) throw Error('AI_REVISION_CONFLICT');
    return value;
  };
  if (task.status === 'waiting_confirmation') {
    const observed = await snapshot();
    const steps = observed.steps.filter(step => step.kind === 'confirmation' && ['pending', 'running'].includes(step.status));
    if (steps.length !== 1) throw unavailable();
    const { runId, stepId } = steps[0], target = { taskId: task.taskId, runId, stepId };
    return one(() => observeApproval(api, task, target, signal, check));
  }
  // One original task page keeps its cursor. All still-unknown steps within
  // the same authorized snapshot are presented as exact references.
  return candidate(async () => (await snapshot()).steps.filter(step => step.status === 'unknown')
    .map(step => ({ original: { kind: 'exception', id: step.stepId, revision: step.revision, expiresAt: null },
      basis: JSON.stringify([step.runId, step.sequence]) })));
}

export function createRentalTaskAttention(api: Api,
  verifiedSubject: (signal: AbortSignal, current: () => boolean) => string): AiTaskAttentionSource {
  return { attentionKinds: ['input', 'approval', 'exception'], async readAttention(query, signal, current) {
    const subject = verifiedSubject(signal, current);
    const check = () => { if (verifiedSubject(signal, current) !== subject) throw Error('AI_SCOPE_CHANGED'); };
    const filters = { limit: query.taskId ? 1 : AI_TASK_ATTENTION_PAGE_SIZE, initiatorId: subject, statuses };
    const command: AiTaskMetadataQueryDraft = { ...filters, ...(query.cursor ? { cursor: query.cursor } : {}),
      ...(query.taskId ? { taskIds: [query.taskId] } : {}) };
    const page = await api.list(command, signal);
    check();
    if (!isAiTaskMetadataPage(page, command) || page.nextCursor !== null && page.nextCursor === query.cursor) throw unavailable();
    const observations = await Promise.allSettled(page.items.map(task => observeCandidate(api, task, signal, check)));
    check();
    const candidates: Candidate[] = [];
    let incomplete = false;
    for (const observation of observations) {
      if (observation.status === 'rejected') {
        // Snapshot/review/input permissions can be narrower than metadata.
        // Reauthorize every original candidate below, including failed reads.
        incomplete = true;
      } else if (observation.value) candidates.push(observation.value);
    }
    // Task metadata alone cannot prove a proposal is still pending or the
    // same question is still open. Re-read the exact original set; a changed
    // original is never substituted for one already selected in this read.
    const confirmed = await Promise.allSettled(candidates.map(async candidate => {
      const renewed = await candidate.recheck();
      if (!renewed.length) return null;
      const keys = new Set(renewed.map(observationKey));
      if (keys.size !== candidate.observations.length || keys.size !== renewed.length
        || !candidate.observations.every(item => keys.has(observationKey(item)))) throw Error('AI_REVISION_CONFLICT');
      return candidate;
    }));
    check();
    // Reauthorize the entire original page after the optional material reads,
    // including tasks without a visible item and the original cursor anchor.
    const fresh = await api.list(command, signal);
    check();
    if (!isAiTaskMetadataPage(fresh, command)) throw unavailable();
    const items: AiTaskAttentionItem[] = [];
    for (const result of confirmed) {
      if (result.status === 'rejected') incomplete = true;
      else if (result.value) {
        // The shared reader compares original expiries with the checkedAt
        // carried by the final server metadata window and converts that bound
        // to a monotonic deadline. Do not filter using this browser's clock.
        const originals = result.value.observations.map(item => item.original);
        const item = projectAiTaskAttentionItem(result.value.task, originals);
        if (item) items.push(item);
      }
    }
    const projected = projectAiTaskPreviewMetadata(items, page, fresh);
    return { ...projected, incomplete: incomplete || projected.incomplete };
  } };
}
