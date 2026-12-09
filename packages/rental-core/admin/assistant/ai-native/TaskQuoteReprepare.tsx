
/** Task-center consumer of the server-derived original quote selection.
 * The existing human review and linked reprepare keep their separate receipts,
 * approvals and Core execution. Mounting this consumer performs no request. */
import { useEffect, useRef, useState } from 'react';
import { TaskHumanApproval, type TaskOrderReviewReference } from './TaskHumanApproval';
import { QuoteReprepare } from './QuoteReprepare';
import type { AiWorkbenchFieldMaterialDraft, AiApprovalApplicationReferenceDraft, AiTaskReviewQueryDraft } from '@rental-os/shared';
import type { WorkbenchQuoteParameterReview } from './workbench-input-review-session';
import { useRentalAssistant } from '../host';

export function TaskQuoteReprepare({ taskId, identity, current, onAccessDenied, parameterReview,
  revalidateParameters, onParameterReviewed, requestedProposal, observationKey = '' }: {
  taskId: string; identity: string; current(): boolean; onAccessDenied(): void;
  parameterReview?: WorkbenchQuoteParameterReview | null;
  revalidateParameters?(review: WorkbenchQuoteParameterReview, signal: AbortSignal): Promise<AiWorkbenchFieldMaterialDraft>;
  onParameterReviewed?(status: 'adopted' | 'conflict'): void;
  requestedProposal?: AiTaskReviewQueryDraft & { proposal: AiApprovalApplicationReferenceDraft };
  observationKey?: string;
}) {
  const { currentSessionEpoch, currentSessionSignal, useAuthStore } = useRentalAssistant();
  const auth = useAuthStore(), epoch = currentSessionEpoch(), signal = currentSessionSignal();
  const authority = (state: typeof auth) => JSON.stringify([state.tenant?.tenantId, state.currentWorkspaceId, state.user, state.sessionVerified]);
  const authorization = authority(auth), owner = JSON.stringify([identity, taskId, authorization, epoch]);
  const [source, setSource] = useState<{ owner: string; basis: string; value: TaskOrderReviewReference; reviewed: boolean } | null>(null);
  const [documentVisible, setDocumentVisible] = useState(() => !document.hidden);
  const scope = useRef({ owner, current, onAccessDenied }); scope.current = { owner, current, onAccessDenied };
  const owns = () => scope.current.owner === owner && !signal.aborted && currentSessionEpoch() === epoch
    && authorization === authority(useAuthStore.getState());
  const active = () => owns() && !document.hidden && scope.current.current();
  const clear = () => setSource(previous => previous?.owner === owner ? null : previous);
  const requireReview = () => setSource(previous => previous?.owner === owner && previous.reviewed ? { ...previous, reviewed: false } : previous);
  const deny = () => { if (owns()) { clear(); scope.current.onAccessDenied(); } };
  const visible = documentVisible && active();
  useEffect(() => {
    const retract = () => { setDocumentVisible(!document.hidden); if (document.hidden) requireReview(); };
    setSource(previous => previous?.owner === owner ? previous : null);
    document.addEventListener('visibilitychange', retract);
    signal.addEventListener('abort', clear);
    return () => { document.removeEventListener('visibilitychange', retract); signal.removeEventListener('abort', clear); };
  }, [owner, signal]);
  useEffect(() => { if (!visible) requireReview(); }, [owner, visible]);
  return <>
    <TaskHumanApproval key={owner} taskId={taskId} identity={identity} current={active} onAccessDenied={deny}
      requestedProposal={requestedProposal} observationKey={observationKey}
      onOrderReviewed={value => {
        if (!active()) return;
        setSource(value?.taskId === taskId && value.selection ? { owner, basis: observationKey, value: structuredClone(value), reviewed: true } : null);
      }} />
    <div hidden={!visible} inert={!visible}>
    {source?.owner === owner && source.value.selection && source.value.taskId === taskId && <QuoteReprepare
      key={JSON.stringify([owner, source.value.selection.draftVersion, source.value.selection.taskId,
        source.value.selection.runId, source.value.selection.selectionId, source.value.selection.originalInputRef, source.value.selection.inputHash])}
      selection={source.value.selection}
      parameterReview={parameterReview?.candidate.binding.taskId === taskId ? parameterReview : null}
      revalidateParameters={revalidateParameters} onParameterReviewed={onParameterReviewed}
      newWorkAllowed={source.reviewed && source.basis === observationKey}
      original={source.value.original} showOriginalApproval={false} identity={identity} current={active} onAccessDenied={deny} />}
    </div>
  </>;
}
