/** CRM目标与候选计划是业务草稿，不是公共Task、批准或已执行结果。 */
import { z } from "zod";
import { CrmIdSchema, CrmMemberIdSchema, CrmRevisionSchema } from "./contract-values";
import { CrmAiResearchToolCodeSchema, CRM_AI_RESEARCH_TOOL_VERSION } from "./ai-research-contracts";

const at = z.string().datetime({ precision: 3 }), hash = z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
const text = (maximum: number) => z.string().trim().min(1).max(maximum).regex(/^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+$/);
export const CrmAgentSubjectSchema = z.object({ objectType: z.enum(["customer", "lead"]), id: CrmIdSchema,
  expectedRevision: CrmRevisionSchema }).strict();
export type CrmAgentSubject = z.infer<typeof CrmAgentSubjectSchema>;
export const CrmAgentGoalDefinitionSchema = z.object({ name: text(100), mode: z.enum(["acquisition", "maintenance"]), objective: text(4000),
  subjects: z.array(CrmAgentSubjectSchema).max(20).default([]), deadline: at.nullable().default(null),
  success: z.object({ kind: z.enum(["leads_admitted", "customer_followups", "manual_review"]), target: z.number().int().min(1).max(1000) }).strict().nullable().default(null),
  limits: z.object({ steps: z.number().int().min(1).max(32).nullable(), modelCalls: z.number().int().min(1).max(100).nullable(),
    modelTokens: z.number().int().min(1).max(1000000).nullable(), replans: z.number().int().min(0).max(10).nullable(),
    sourceQueries: z.number().int().min(0).max(1000).nullable(), outboundMessages: z.number().int().min(0).max(1000).nullable() }).strict(),
  allowedTools: z.array(CrmAiResearchToolCodeSchema).max(2).default([]), exclusions: z.array(text(160)).max(10).default([]),
  stopConditions: z.array(text(240)).max(10).default([]) }).strict();
export type CrmAgentGoalDefinition = z.infer<typeof CrmAgentGoalDefinitionSchema>;
export const CrmAgentPlanStepSchema = z.object({ id: CrmIdSchema, toolCode: CrmAiResearchToolCodeSchema,
  subject: CrmAgentSubjectSchema, dependsOn: z.array(CrmIdSchema).max(31).default([]), reason: text(240) }).strict();
export type CrmAgentPlanStep = z.infer<typeof CrmAgentPlanStepSchema>;
export const CrmAgentPlanDraftSchema = z.object({ version: CrmRevisionSchema, goalDefinitionHash: hash,
  toolVersion: z.literal(CRM_AI_RESEARCH_TOOL_VERSION), steps: z.array(CrmAgentPlanStepSchema).max(32),
  createdAt: at, createdBy: CrmMemberIdSchema, state: z.literal("draft") }).strict();
export const CrmAgentGoalSchema = z.object({ id: CrmIdSchema, ownerId: CrmMemberIdSchema, revision: CrmRevisionSchema,
  state: z.enum(["draft", "archived"]), definition: CrmAgentGoalDefinitionSchema, definitionHash: hash,
  lastPlanVersion: z.number().int().safe().nonnegative(), plan: CrmAgentPlanDraftSchema.nullable(), createdAt: at, updatedAt: at }).strict();
export type CrmAgentGoal = z.infer<typeof CrmAgentGoalSchema>;
export const CrmAgentGoalMissingSchema = z.enum(["subjects", "deadline", "success", "limits", "allowed_tools", "stop_conditions", "plan_steps"]);
export const CrmAgentGoalReadSchema = z.object({ goal: CrmAgentGoalSchema, missing: z.array(CrmAgentGoalMissingSchema).max(7),
  planning: z.literal("unavailable"), execution: z.literal("unavailable") }).strict();
const reason = text(240), command = z.object({ operationId: CrmIdSchema, expectedRevision: CrmRevisionSchema, reason }).strict();
export const CreateCrmAgentGoalSchema = z.object({ operationId: CrmIdSchema, definition: CrmAgentGoalDefinitionSchema }).strict();
export const SaveCrmAgentGoalSchema = command.extend({ definition: CrmAgentGoalDefinitionSchema });
export const SaveCrmAgentPlanSchema = command.extend({ steps: z.array(CrmAgentPlanStepSchema).max(32) });
export const ArchiveCrmAgentGoalSchema = command;
export const CrmAgentGoalReceiptSchema = z.object({ operationId: CrmIdSchema, goalId: CrmIdSchema, revision: CrmRevisionSchema,
  action: z.enum(["created", "updated", "plan_saved", "archived"]), planVersion: CrmRevisionSchema.nullable() }).strict();
export type CrmAgentGoalReceipt = z.infer<typeof CrmAgentGoalReceiptSchema>;
export const CrmAgentGoalReceiptLookupSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("recorded"), receipt: CrmAgentGoalReceiptSchema }).strict(), z.object({ status: z.literal("unavailable") }).strict()]);
export const CrmAgentGoalCursorSchema = z.object({ id: CrmIdSchema, createdAt: at }).strict();
export const CrmAgentGoalQuerySchema = z.object({ before: CrmAgentGoalCursorSchema.optional(), includeArchived: z.boolean().default(false),
  limit: z.number().int().min(1).max(30).default(20) }).strict();
export const CrmAgentGoalPageSchema = z.object({ rows: z.array(CrmAgentGoalReadSchema).max(30), next: CrmAgentGoalCursorSchema.nullable() }).strict();
export const CrmAgentGoalHistoryQuerySchema = z.object({ before: CrmRevisionSchema.optional(), limit: z.number().int().min(1).max(30).default(20) }).strict();
export const CrmAgentGoalVersionSummarySchema = z.object({ revision: CrmRevisionSchema, action: CrmAgentGoalReceiptSchema.shape.action,
  at, planVersion: CrmRevisionSchema.nullable() }).strict();
export const CrmAgentGoalHistorySchema = z.object({ rows: z.array(CrmAgentGoalVersionSummarySchema).max(30), next: CrmRevisionSchema.nullable() }).strict();
export const CRM_AGENT_GOAL_PERMISSIONS = [{ resource: "agent", action: "manage", name: "保存本人 CRM Agent 目标与候选计划" }] as const;
