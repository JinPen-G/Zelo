/** CRM首次跟进模板和最小执行结果；公共规则版、队列、围栏仍由底座维护。 */
import { z } from "zod";
import { CrmIdSchema, CrmMemberIdSchema, CrmRevisionSchema } from "./contract-values";

export const CrmFirstFollowUpInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  title: z.string().trim().min(1).max(160),
  delayHours: z.number().int().min(1).max(720)
}).strict();
export type CrmFirstFollowUpInput = z.infer<typeof CrmFirstFollowUpInputSchema>;
export const CrmAutomationRuleIdSchema = z.string().regex(/^rule_[a-f0-9-]{36}$(?![\s\S])/);
export const CrmFirstFollowUpRuleSchema = z.object({
  id: CrmAutomationRuleIdSchema, ownerId: CrmMemberIdSchema, revision: CrmRevisionSchema,
  enabled: z.boolean(), publishedVersion: CrmRevisionSchema.nullable(), publishedHash: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
  draft: CrmFirstFollowUpInputSchema, updatedAt: z.string().datetime({ precision: 3 })
}).strict();
export type CrmFirstFollowUpRule = z.infer<typeof CrmFirstFollowUpRuleSchema>;
export const CrmAutomationSettingsSchema = z.object({
  rule: CrmFirstFollowUpRuleSchema.nullable(),
  eventHandoff: z.enum(["configured", "unavailable"]),
  worker: z.enum(["disabled", "stopped", "running", "unavailable"])
}).strict();
export const SaveCrmFirstFollowUpSchema = CrmFirstFollowUpInputSchema.extend({
  operationId: CrmIdSchema, expectedRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
}).strict();
export const PublishCrmFirstFollowUpSchema = z.object({ operationId: CrmIdSchema,
  expectedRevision: CrmRevisionSchema, draftHash: z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/)
}).strict();
export const DisableCrmFirstFollowUpSchema = z.object({ operationId: CrmIdSchema, expectedRevision: CrmRevisionSchema }).strict();
export const CrmAutomationReceiptSchema = z.object({ operationId: CrmIdSchema, ruleId: CrmAutomationRuleIdSchema,
  revision: CrmRevisionSchema, action: z.enum(["saved", "published", "disabled"]), publishedVersion: CrmRevisionSchema.nullable()
}).strict();
export type CrmAutomationReceipt = z.infer<typeof CrmAutomationReceiptSchema>;
export const CrmAutomationReceiptLookupSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("recorded"), receipt: CrmAutomationReceiptSchema }).strict(),
  z.object({ status: z.literal("unavailable") }).strict()
]);
export const CrmAutomationDraftPreviewSchema = z.object({ hash: z.string().regex(/^[a-f0-9]{64}$/),
  draft: CrmFirstFollowUpInputSchema }).strict();
export const CrmFirstFollowUpEffectSchema = z.object({
  id: CrmIdSchema, customerId: CrmIdSchema, ownerId: CrmMemberIdSchema,
  eventId: z.string().min(1).max(128), actionKey: z.string().min(1).max(191), operationId: CrmIdSchema,
  state: z.enum(["task_created", "existing_task", "existing_activity"]),
  taskId: CrmIdSchema.nullable(), at: z.string().datetime({ precision: 3 })
}).strict();
export type CrmFirstFollowUpEffect = z.infer<typeof CrmFirstFollowUpEffectSchema>;
export const CRM_AUTOMATION_PERMISSIONS = [
  { resource: "automation", action: "read", name: "读取本人CRM自动化模板与原结果" },
  { resource: "automation", action: "manage", name: "维护本人CRM自动化草稿" },
  { resource: "automation", action: "publish", name: "发布或停用本人CRM自动化版本" },
  { resource: "automation", action: "run", name: "委托CRM自动化执行本人首次跟进" }
] as const;
