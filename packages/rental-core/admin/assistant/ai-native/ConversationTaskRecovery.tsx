/** Bind the existing recovery controls to one admitted original conversation
 * turn. Target reads recheck the original task/source; historical views never
 * grant a new recovery lease, approval or general GUI takeover authority. */
import { useMemo, useRef } from 'react';
import { AI_CONVERSATION_DRAFT_VERSION, validateAiConversationAdmissionDraft, validateAiConversationTurnDraft,
  type AiConversationTurnObservationDraft, type AiTaskSnapshotDraft } from '@rental-os/shared';
import { displaySame } from '@rental-os/rental-legacy-ai-admin/source/ai-native/workbench-display-host';
import { taskCenterSnapshotKey } from '@rental-os/rental-legacy-ai-admin/source/ai-native/task-center-reader';
import { TaskRecovery } from '../../task-center/TaskRecovery';
import { useRentalTaskCenter } from '../../task-center/runtime';
import type { TaskRecoveryLocator } from '../../task-center/task-recovery-session';

export function ConversationTaskRecovery({ identity, conversationId, turn, snapshot, readOnly, current, onAccessDenied }: {
  identity: string; conversationId: string; turn: AiConversationTurnObservationDraft; snapshot?: AiTaskSnapshotDraft;
  readOnly: boolean; current(): boolean; onAccessDenied(): void;
}) {
  const { aiConversationsApi, aiTaskRecoveryApi } = useRentalTaskCenter();
  const owner = JSON.stringify([identity, conversationId, turn]);
  const observationKey = snapshot ? taskCenterSnapshotKey(snapshot) : '';
  const scope = useRef({ owner, snapshot, current }); scope.current = { owner, snapshot, current };
  const locate = useMemo<TaskRecoveryLocator>(() => async (taskId, signal) => {
    const check = () => {
      if (signal.aborted || scope.current.owner !== owner || document.hidden || !scope.current.current()
        || !validateAiConversationTurnDraft(turn) || turn.task?.taskId !== taskId) throw Error('AI_SCOPE_CHANGED');
    };
    const reference = { draftVersion: AI_CONVERSATION_DRAFT_VERSION, conversationId, admissionKey: turn.admissionKey };
    const admission = async () => {
      check(); const result = await aiConversationsApi.admission(reference, signal); check();
      if (!validateAiConversationAdmissionDraft(result, reference) || !displaySame(result.result, turn)) throw Error('AI_REVISION_CONFLICT');
    };
    await admission();
    const basis = scope.current.snapshot, key = basis ? taskCenterSnapshotKey(basis) : '';
    const target = await aiTaskRecoveryApi.locate(taskId, signal); check();
    if (!displaySame(target.original, turn.original) || target.snapshot.task.taskId !== taskId
      || basis && (target.snapshot.task.revision !== basis.revision || target.snapshot.task.eventCursor !== basis.cursor
        || target.snapshot.task.status !== basis.status)) throw Error('AI_REVISION_CONFLICT');
    await admission();
    if (key !== (scope.current.snapshot ? taskCenterSnapshotKey(scope.current.snapshot) : '')) throw Error('AI_REVISION_CONFLICT');
    return target;
  }, [owner, aiConversationsApi, aiTaskRecoveryApi]);
  if (!turn.task || !current()) return null;
  return <TaskRecovery identity={identity} taskId={turn.task.taskId} locate={locate} observationKey={observationKey}
    current={current} readOnly={readOnly} onAccessDenied={onAccessDenied} />;
}
