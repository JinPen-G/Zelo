/** Observation methods never execute. Only explicit human decision/continue
 * methods mutate; original server domain policies and hosts remain mandatory.
 * Canonical HTTP retains tenant/session handling and abort lifetimes. */
import { AI_TASK_CENTER_HTTP_DRAFT, AI_TASK_BUSINESS_LOCATORS, isAiTaskBusinessLocatorPage,
  type AiTaskMetadataPageDraft, type AiTaskMetadataQueryDraft,
  type AiTaskSnapshotDraft, type AiTaskEventPageDraft, type AiTaskEventResetDraft,
  type AiTaskModelObservationDraft, type AiTaskBudgetUsagePageDraft, type AiTaskBudgetUsageSummaryDraft,
  type AiTaskOutcomeSampleDraft, type AiTaskPerformanceObservationDraft, type AiTaskClientVisibleReportDraft,
  type AiTaskClientVisibleReceiptDraft, type AiTaskConfirmationHistoryDraft,
  type AiTaskReviewQueryDraft, type AiTaskDecisionQueryDraft, type AiTaskHumanReviewDraft, type AiTaskHumanDecisionReceiptDraft,
  type AiTaskBusinessObservationDraft, type AiTaskHumanContinueDraft, type AiTaskHumanContinuationDraft,
  type AiTaskModelSourceQueryDraft, type AiTaskModelSourceObservationDraft,
  type AiTaskStopQueryDraft, type AiTaskStopObservationDraft, type AiTaskClarificationAnswerDraft,
  type AiTaskClarificationObservationDraft, type AiTaskClarificationProgressDraft, type AiTaskClarificationReceiptQueryDraft } from "@rental-os/shared/ai-admin";
import type { AdminRuntime } from "@rental-os/platform-admin/runtime";
import { isAiTaskWorkspaceReference, type AiTaskWorkspaceReferenceDraft } from '@rental-os/shared/ai-admin';
import { AI_TASK_PLAN_OBSERVATION_LIMITS, isAiTaskPlanObservation,
  type AiTaskPlanObservationDraft } from '@rental-os/platform-contracts/ai-task-plan';
import { isAiTaskGoalVerification, type AiTaskGoalVerificationDraft } from '@rental-os/platform-contracts/ai-goal-verification';
import { AI_APPROVAL_RESPONSE_TIMEOUT_MS, AI_EXECUTION_RESPONSE_TIMEOUT_MS } from "./aiRequestTiming";
import { isAiTaskRelatedRead, type AiTaskRelatedRead, type AiTaskReadRelation } from '@rental-os/platform-contracts';

export function createAiTaskCenterApi(runtime: AdminRuntime) {
const { currentSessionSignal } = runtime;
async function read<T>(action: Exclude<keyof typeof AI_TASK_CENTER_HTTP_DRAFT, 'basePath'>, data: unknown, signal: AbortSignal): Promise<T> {
  if (typeof AI_TASK_CENTER_HTTP_DRAFT[action] !== 'string' || signal.aborted) throw Error('AI_RESOURCE_UNAVAILABLE');
  const result = await runtime.request<T>(`/${AI_TASK_CENTER_HTTP_DRAFT.basePath}/${AI_TASK_CENTER_HTTP_DRAFT[action]}`,
    { method: "post", data, signal: AbortSignal.any([signal, currentSessionSignal()]),
      ...(action === 'stop' ? { retryAuthentication: false } : {}),
      ...(action === 'decision' ? { timeout: AI_APPROVAL_RESPONSE_TIMEOUT_MS }
        : ['continue', 'continueInput'].includes(action) ? { timeout: AI_EXECUTION_RESPONSE_TIMEOUT_MS } : {}) });
  return result;
}
return Object.freeze({
  verification: async (taskId: string, signal: AbortSignal): Promise<AiTaskGoalVerificationDraft> => {
    const result = await read<unknown>('verification', { taskId }, signal);
    if (!isAiTaskGoalVerification(result, taskId)) throw Error('AI_RESOURCE_UNAVAILABLE');
    return result;
  },
  plans: async (taskId: string, signal: AbortSignal): Promise<AiTaskPlanObservationDraft> => {
    const result = await read<unknown>('plans', { taskId }, signal);
    if (!isAiTaskPlanObservation(result, taskId)
      || new TextEncoder().encode(JSON.stringify(result)).length > AI_TASK_PLAN_OBSERVATION_LIMITS.bytes) throw Error('AI_RESOURCE_UNAVAILABLE');
    return result;
  },
  workspace: async (taskId: string, signal: AbortSignal, relation?: AiTaskReadRelation): Promise<AiTaskWorkspaceReferenceDraft> => {
    const result = await read<unknown>('workspace', { taskId, ...(relation ? { relation } : {}) }, signal);
    if (!isAiTaskWorkspaceReference(result, taskId)) throw Error('AI_RESOURCE_UNAVAILABLE');
    return result;
  },
  input: (taskId: string, signal: AbortSignal) => read<AiTaskClarificationObservationDraft>('input', { taskId }, signal),
  resumeInput: (input: AiTaskClarificationAnswerDraft, signal: AbortSignal) => read<AiTaskClarificationProgressDraft>('resumeInput', input, signal),
  inputReceipt: (input: AiTaskClarificationAnswerDraft | AiTaskClarificationReceiptQueryDraft, signal: AbortSignal) => read<AiTaskClarificationProgressDraft>('inputReceipt', input, signal),
  continueInput: (input: AiTaskClarificationAnswerDraft | AiTaskClarificationReceiptQueryDraft, signal: AbortSignal) => read<AiTaskClarificationProgressDraft>('continueInput', input, signal),
  list: (input: AiTaskMetadataQueryDraft, signal: AbortSignal) => read<AiTaskMetadataPageDraft>("list", input, signal),
  snapshot: (taskId: string, signal: AbortSignal) => read<AiTaskSnapshotDraft>("snapshot", { taskId }, signal),
  relatedSnapshot: async (taskId: string, relation: AiTaskReadRelation, signal: AbortSignal): Promise<AiTaskRelatedRead> => {
    const value = await read<unknown>('snapshot', { taskId, relation }, signal);
    if (!isAiTaskRelatedRead(value, taskId, relation)) throw Error('AI_RESOURCE_UNAVAILABLE');
    return value;
  },
  events: (taskId: string, after: string, signal: AbortSignal) => read<AiTaskEventPageDraft | AiTaskEventResetDraft>("events", { taskId, after, limit: 50 }, signal),
  result: (taskId: string, resultId: string, signal: AbortSignal) => read<AiTaskModelObservationDraft>("result", { taskId, resultId, includeModel: true }, signal),
  source: (input: AiTaskModelSourceQueryDraft, signal: AbortSignal) => read<AiTaskModelSourceObservationDraft>("source", input, signal),
  stop: (input: AiTaskStopQueryDraft, signal: AbortSignal) => read<AiTaskStopObservationDraft>('stop', input, signal),
  stopReceipt: (input: AiTaskStopQueryDraft, signal: AbortSignal) => read<AiTaskStopObservationDraft>('stopReceipt', input, signal),
  usage: (taskId: string, signal: AbortSignal, after?: string) => read<AiTaskBudgetUsagePageDraft>("usage", { taskId, limit: 20, ...(after ? { after } : {}) }, signal),
  usageSummary: (taskId: string, signal: AbortSignal) => read<AiTaskBudgetUsageSummaryDraft>('usageSummary', { taskId }, signal),
  outcomes: (taskIds: readonly string[], signal: AbortSignal) => read<AiTaskOutcomeSampleDraft>('outcomes', { taskIds: [...taskIds] }, signal),
  performance: (taskId: string, signal: AbortSignal) => read<AiTaskPerformanceObservationDraft>('performance', { taskId, usageLimit: 20 }, signal),
  reportVisible: (input: AiTaskClientVisibleReportDraft, signal: AbortSignal) => read<AiTaskClientVisibleReceiptDraft>('visibleReport', structuredClone(input), signal),
  confirmation: (input: AiTaskReviewQueryDraft, signal: AbortSignal) => read<AiTaskConfirmationHistoryDraft>("confirmation", input, signal),
  review: (input: AiTaskReviewQueryDraft, signal: AbortSignal) => read<AiTaskHumanReviewDraft>("review", input, signal),
  decision: (input: AiTaskDecisionQueryDraft, signal: AbortSignal) => read<AiTaskHumanDecisionReceiptDraft>("decision", input, signal),
  decisionReceipt: (input: AiTaskDecisionQueryDraft, signal: AbortSignal) => read<AiTaskHumanDecisionReceiptDraft>("decisionReceipt", input, signal),
  business: (input: AiTaskReviewQueryDraft, signal: AbortSignal) => read<AiTaskBusinessObservationDraft>("business", input, signal),
  businessLocators: async (taskId: string, signal: AbortSignal) => {
    const result = await read<unknown>('business', { taskId, view: AI_TASK_BUSINESS_LOCATORS.view }, signal);
    if (!isAiTaskBusinessLocatorPage(result, taskId)) throw Error('AI_RESOURCE_UNAVAILABLE');
    return result;
  },
  continue: (input: AiTaskHumanContinueDraft, signal: AbortSignal) => read<AiTaskHumanContinuationDraft>("continue", input, signal)
});

}
