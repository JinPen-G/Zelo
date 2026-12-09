/** Exact owned Task -> original turn -> immutable conversation capability.
 * Metadata only; archive/deletion never cancels Task or grants a new round.
 * No executable path, body, credential or current-model dependency is read. */
import type { PrismaClient } from '@prisma/client';
import { CoreAiConversationBindingSchema, CoreAiConversationPresetSchema } from '@rental-os/core-contracts/ai';
import { AI_TASK_WORKSPACE_REFERENCE_VERSION, type AiTaskWorkspaceReferenceDraft } from '@rental-os/shared';
import { requestFingerprint } from '@rental-os/platform-contracts/request-fingerprint';
import { AiTaskRepositoryError, type AiTaskRepository } from './ai-task.repository';
export type TaskWorkspaceDb = Pick<PrismaClient, 'aiTask' | 'aiConversationTurn' | 'aiConversation'>;
export function hasTaskWorkspaceDb(db: Partial<TaskWorkspaceDb>): db is TaskWorkspaceDb {
  return typeof db.aiTask?.findFirst === 'function' && typeof db.aiConversationTurn?.findMany === 'function'
    && typeof db.aiConversation?.findFirst === 'function';
}

export async function readTaskWorkspaceReference(db: TaskWorkspaceDb, tasks: Pick<AiTaskRepository, 'resolveAccess'>,
  taskId: string): Promise<AiTaskWorkspaceReferenceDraft> {
  const access = await tasks.resolveAccess(taskId, 'read_metadata');
  const read = async () => {
    const task = await db.aiTask.findFirst({ where: access.where });
    if (!task || task.id !== taskId || task.ownerKind !== 'USER' || task.audience !== 'OPERATOR')
      throw new AiTaskRepositoryError('AI_ACCESS_DENIED');
    let target: AiTaskWorkspaceReferenceDraft['conversation'] = null;
    const turns = task.inputRef ? await db.aiConversationTurn.findMany({ where: { scopeId: task.scopeId,
      ownerId: task.ownerId, originalRequestId: task.inputRef }, take: 2 }) : [];
    if (turns.length > 1) throw new AiTaskRepositoryError('AI_STORAGE_UNAVAILABLE');
    const turn = turns[0];
    let conversation;
    if (turn) {
      if (turn.scopeId !== task.scopeId || turn.ownerId !== task.ownerId || turn.originalRequestId !== task.inputRef
        || turn.capabilityCode !== task.sceneCode || turn.capabilityVersion !== task.sceneVersion)
        throw new AiTaskRepositoryError('AI_STORAGE_UNAVAILABLE');
      conversation = await db.aiConversation.findFirst({ where: { id: turn.conversationId, scopeId: task.scopeId,
        ownerId: task.ownerId, deletedAt: null, status: { in: ['active', 'archived'] } } });
      if (conversation?.coreAiBinding != null) {
        const parsed = CoreAiConversationBindingSchema.safeParse(conversation.coreAiBinding);
        if (!parsed.success) throw new AiTaskRepositoryError('AI_STORAGE_UNAVAILABLE');
        const binding = parsed.data;
        if (binding.subjectId !== task.ownerId || binding.audience !== 'operator' || binding.tenantId !== access.scope.tenantId
          || conversation.capabilityCode !== turn.capabilityCode || conversation.capabilityVersion !== turn.capabilityVersion)
          throw new AiTaskRepositoryError('AI_STORAGE_UNAVAILABLE');
        target = { conversationId: conversation.id, admissionKey: turn.admissionKey,
          capabilityPreset: CoreAiConversationPresetSchema.parse({ coreId: binding.coreId, presetId: binding.presetId,
            templateVersion: binding.templateVersion, templateDigest: binding.templateDigest }) };
      }
    }
    const projection: AiTaskWorkspaceReferenceDraft = { referenceVersion: AI_TASK_WORKSPACE_REFERENCE_VERSION,
      taskId, sceneCode: task.sceneCode, sceneVersion: task.sceneVersion, conversation: target, execution: 'read_only_no_start_no_dispatch' };
    return { projection, hash: requestFingerprint({ task: { id: task.id, revision: task.revision, inputRef: task.inputRef,
      inputHash: task.inputHash, status: task.status }, turn, conversation }) };
  };
  const before = await read(), current = await tasks.resolveAccess(taskId, 'read_metadata');
  if (current.bindingKey !== access.bindingKey) throw new AiTaskRepositoryError('AI_ACCESS_DENIED');
  const after = await read();
  if (after.hash !== before.hash) throw new AiTaskRepositoryError('AI_REVISION_CONFLICT');
  if ((await tasks.resolveAccess(taskId, 'read_metadata')).bindingKey !== access.bindingKey)
    throw new AiTaskRepositoryError('AI_ACCESS_DENIED');
  return after.projection;
}
