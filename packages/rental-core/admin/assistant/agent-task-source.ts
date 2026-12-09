/** Shared Agent navigation reads the existing owner TaskCenter API. It keeps
 * the original session and returns metadata locators, never a route or action. */
import { isAiTaskMetadataPage } from '@rental-os/platform-contracts';
import type { PlatformAgentTaskSource } from '@rental-os/platform-admin/application';
import type { createRentalAssistantContext } from './host';

export const RENTAL_AGENT_TASK_SOURCE_ID = 'original-agent-tasks';

export function createRentalAgentTaskSources(context: ReturnType<typeof createRentalAssistantContext>): readonly PlatformAgentTaskSource[] {
  const check = (signal: AbortSignal, current: () => boolean) => {
    const auth = context.session.useAuthStore.getState();
    if (signal.aborted || !current() || !auth.sessionVerified || !auth.token || !auth.user || auth.user.isSaasAdmin
      || !auth.tenant?.tenantId || !auth.currentWorkspaceId) throw new DOMException('原任务来源已失效', 'AbortError');
  };
  return [{ coreId: 'rental', id: RENTAL_AGENT_TASK_SOURCE_ID, pageId: 'ai-tasks',
    label: { default: '任务', translations: { 'en-US': 'Tasks' } },
    sceneLabels: {
      order_explanation: { default: '订单解释', translations: { 'en-US': 'Order explanation' } },
      opening_diagnosis: { default: '开业诊断', translations: { 'en-US': 'Opening diagnosis' } },
      quote_clarification: { default: '租赁报价', translations: { 'en-US': 'Rental quote' } },
      ordinary_profile_change: { default: '资料修改', translations: { 'en-US': 'Profile change' } },
      'ai.capability.text': { default: '模型能力检测', translations: { 'en-US': 'Model capability check' } },
    },
    list: async (query, signal, current) => {
      check(signal, current);
      const result = await context.aiTaskCenterApi.list(query, signal);
      check(signal, current);
      if (!isAiTaskMetadataPage(result, query)) throw Error('AI_RESOURCE_UNAVAILABLE');
      return result;
    },
    workspace: async (taskId, signal, current) => {
      check(signal, current);
      const result = await context.aiTaskCenterApi.workspace(taskId, signal);
      check(signal, current);
      return result;
    },
  }];
}
