/** 目标HTTP与原收据同源；没有运行/模型/批准端点，草稿保存不产生外部副作用。 */
import { z } from "zod";
import { CrmIdSchema } from "./contract-values";
import { CreateCrmAgentGoalSchema, SaveCrmAgentGoalSchema, SaveCrmAgentPlanSchema, ArchiveCrmAgentGoalSchema, CrmAgentGoalReadSchema,
  CrmAgentGoalReceiptSchema, CrmAgentGoalReceiptLookupSchema, CrmAgentGoalQuerySchema, CrmAgentGoalPageSchema,
  CrmAgentGoalHistoryQuerySchema, CrmAgentGoalHistorySchema } from "./agent-goal-contracts";
const read = { resource: "agent", permission: "read", purpose: "business", startsNewBusiness: false } as const;
const write = { ...read, permission: "manage", method: "POST" } as const;
const goal = z.object({ goalId: CrmIdSchema }).strict();
export const CRM_AGENT_GOAL_HTTP = {
  agentGoalQuery: { ...read, method: "POST", path: "agent/goals/query", body: CrmAgentGoalQuerySchema, response: CrmAgentGoalPageSchema, summary: "读取本人当前获权的Agent目标草稿" },
  agentGoalRead: { ...read, method: "GET", path: "agent/goals/:goalId", params: goal, response: CrmAgentGoalReadSchema, summary: "重核原范围读取目标和候选计划" },
  agentGoalCreate: { ...write, path: "agent/goals", body: CreateCrmAgentGoalSchema, response: CrmAgentGoalReceiptSchema, summary: "保存本人自然语言目标草稿与缺项" },
  agentGoalUpdate: { ...write, path: "agent/goals/:goalId", params: goal, body: SaveCrmAgentGoalSchema, response: CrmAgentGoalReceiptSchema, summary: "按原修订更新目标，旧计划保留历史" },
  agentGoalPlan: { ...write, path: "agent/goals/:goalId/plan", params: goal, body: SaveCrmAgentPlanSchema, response: CrmAgentGoalReceiptSchema, summary: "保存范围内有界无环的研究计划候选" },
  agentGoalArchive: { ...write, path: "agent/goals/:goalId/archive", params: goal, body: ArchiveCrmAgentGoalSchema, response: CrmAgentGoalReceiptSchema, summary: "归档尚未开始执行的本人目标草稿" },
  agentGoalHistory: { ...read, method: "POST", path: "agent/goals/:goalId/history", params: goal, body: CrmAgentGoalHistoryQuerySchema, response: CrmAgentGoalHistorySchema, summary: "读取原目标及计划版本最小历史，不释放旧范围正文" },
  agentGoalReceipt: { ...read, method: "GET", path: "agent/operations/:operationId", params: z.object({ operationId: CrmIdSchema }).strict(),
    purpose: "original_receipt", response: CrmAgentGoalReceiptLookupSchema, summary: "核对本人原目标操作最小收据" }
} as const;
