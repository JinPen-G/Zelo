/** Shared Agent registers the owner's TaskCenter reader and the independent
 * relation readers with the same original session. Sources return task locators. */
import { isAiTaskMetadataPage, type AiTaskAttentionSource, type AiTaskDeliverySource } from '@rental-os/platform-contracts';
import type { PlatformAgentTaskSource } from '@rental-os/platform-admin/application';
import type { createRentalAssistantContext } from './host';
import { createRentalRelatedTaskSources } from './related-task-sources';
import { createRentalTaskAttention } from './agent-task-attention';
import { createRentalTaskDeliveries } from './agent-task-deliveries';
import { createRentalTaskReadFence } from './agent-task-read-fence';

export const RENTAL_AGENT_TASK_SOURCE_ID = 'original-agent-tasks';
const rentalTaskSceneLabels = {
  order_explanation: { default: '订单解释', translations: { 'en-US': 'Order explanation' } },
  opening_diagnosis: { default: '开业诊断', translations: { 'en-US': 'Opening diagnosis' } },
  quote_clarification: { default: '租赁报价', translations: { 'en-US': 'Rental quote' } },
  ordinary_profile_change: { default: '资料修改', translations: { 'en-US': 'Profile change' } },
  'ai.capability.text': { default: '模型能力检测', translations: { 'en-US': 'Model capability check' } },
} satisfies NonNullable<PlatformAgentTaskSource['sceneLabels']>;

export function createRentalAgentTaskSources(context: ReturnType<typeof createRentalAssistantContext>): readonly PlatformAgentTaskSource[] {
  const fence = createRentalTaskReadFence(context.session);
  const attention = createRentalTaskAttention(context.aiTaskCenterApi, fence.requireSubject);
  const deliveries = createRentalTaskDeliveries(context.aiTaskCenterApi, fence.requireSubject);
  const owner: PlatformAgentTaskSource & AiTaskAttentionSource & AiTaskDeliverySource = { coreId: 'rental', id: RENTAL_AGENT_TASK_SOURCE_ID, pageId: 'ai-tasks',
    relations: ['initiator'],
    label: { default: '任务', translations: { 'en-US': 'Tasks' } },
    sceneLabels: rentalTaskSceneLabels, registeredSceneSearch: true,
    list: (query, signal, current) => fence.read(signal, current, async (active, _live, subjectId) => {
      if (query.relation !== undefined) throw Error('AI_INVALID_INPUT');
      if (query.initiatorId !== undefined && query.initiatorId !== subjectId) throw Error('AI_ACCESS_DENIED');
      const command = { ...query, initiatorId: subjectId };
      const result = await context.aiTaskCenterApi.list(command, active);
      if (!isAiTaskMetadataPage(result, command)) throw Error('AI_RESOURCE_UNAVAILABLE');
      return result;
    }),
    workspace: (taskId, signal, current) => fence.read(signal, current, active => context.aiTaskCenterApi.workspace(taskId, active)),
    attentionKinds: attention.attentionKinds,
    readAttention: (query, signal, current) => fence.read(signal, current, (active, live) => attention.readAttention(query, active, live)),
    readDeliveries: (signal, current) => fence.read(signal, current, (active, live) => deliveries.readDeliveries(active, live)),
  };
  return [owner, ...createRentalRelatedTaskSources(context, rentalTaskSceneLabels)];
}
