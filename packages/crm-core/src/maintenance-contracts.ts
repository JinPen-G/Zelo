/** 维护配方只固化受控触发与原事实；触发不是触达批准，也不改写销售状态或联系许可。 */
import { z } from "zod";
import { AutomationScheduleSchema } from "@rental-os/core-contracts/automation";
import { CrmIdSchema, CrmMemberIdSchema, CrmRevisionSchema } from "./contract-values";
import { CrmSegmentCriteriaSchema, CrmSegmentContactBasisSchema } from "./segment-contracts";

const at = z.string().datetime({ precision: 3 }).regex(/^[1-9][0-9]{3}-/);
const hash = z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/), reason = z.string().trim().min(1).max(240);
const days = z.number().int().min(1).max(3650), name = z.string().trim().min(1).max(100);
export const CrmMaintenanceScenarioSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("welcome") }).strict(),
  z.object({ kind: z.literal("follow-up-due") }).strict(),
  z.object({ kind: z.literal("uncontacted"), days }).strict(),
  z.object({ kind: z.literal("opportunity-stalled"), stageId: CrmIdSchema, days }).strict(),
  z.object({ kind: z.literal("post-win"), days }).strict(),
  z.object({ kind: z.literal("dormant"), days }).strict(),
  z.object({ kind: z.literal("renewal"), advanceDays: z.number().int().min(1).max(365) }).strict()
]);
export type CrmMaintenanceScenario = z.infer<typeof CrmMaintenanceScenarioSchema>;
export const CrmMaintenanceInputSchema = z.object({ name, scenario: CrmMaintenanceScenarioSchema,
  criteria: CrmSegmentCriteriaSchema, maxCustomers: z.number().int().min(1).max(100).default(100),
  reentry: z.literal("once_per_basis").default("once_per_basis") }).strict();
export type CrmMaintenanceInput = z.infer<typeof CrmMaintenanceInputSchema>;
export const CreateCrmMaintenanceSchema = CrmMaintenanceInputSchema.extend({ operationId: CrmIdSchema, reason });
export const UpdateCrmMaintenanceSchema = CreateCrmMaintenanceSchema.extend({ expectedRevision: CrmRevisionSchema });
const command = z.object({ operationId: CrmIdSchema, expectedRevision: CrmRevisionSchema, reason }).strict();
export const PublishCrmMaintenanceSchema = command.extend({ draftHash: hash,
  localTime: z.string().regex(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$(?![\s\S])/),
  weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7), startsAt: at, endsAt: at });
export const DisableCrmMaintenanceSchema = command;
export const CrmMaintenancePublicationSchema = z.object({ recipeId: CrmIdSchema, version: CrmRevisionSchema,
  definition: CrmMaintenanceInputSchema, definitionHash: hash, schedule: AutomationScheduleSchema.nullable(), startsAt: at, endsAt: at,
  ruleId: z.string().regex(/^rule_[a-f0-9-]{36}$(?![\s\S])/), ruleVersion: CrmRevisionSchema, ruleHash: hash,
  publishedBy: CrmMemberIdSchema, publishedAt: at }).strict();
export type CrmMaintenancePublication = z.infer<typeof CrmMaintenancePublicationSchema>;
export const CrmMaintenanceRecipeSchema = z.object({ id: CrmIdSchema, ownerId: CrmMemberIdSchema, revision: CrmRevisionSchema,
  state: z.enum(["draft", "active", "paused"]), definition: CrmMaintenanceInputSchema, definitionHash: hash,
  publication: CrmMaintenancePublicationSchema.nullable(), ruleRevision: CrmRevisionSchema.nullable(), createdAt: at, updatedAt: at }).strict();
export type CrmMaintenanceRecipe = z.infer<typeof CrmMaintenanceRecipeSchema>;
export const CrmMaintenanceReceiptSchema = z.object({ operationId: CrmIdSchema, recipeId: CrmIdSchema,
  revision: CrmRevisionSchema, action: z.enum(["created", "updated", "published", "disabled"]), version: CrmRevisionSchema.nullable() }).strict();
export type CrmMaintenanceReceipt = z.infer<typeof CrmMaintenanceReceiptSchema>;
export const CrmMaintenanceReceiptLookupSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("recorded"), receipt: CrmMaintenanceReceiptSchema }).strict(), z.object({ status: z.literal("unavailable") }).strict()
]);
export const CrmMaintenanceQuerySchema = z.object({ offset: z.number().int().min(0).max(10000).default(0),
  limit: z.number().int().min(1).max(30).default(20) }).strict();
const worker = z.enum(["disabled", "stopped", "running", "unavailable"]);
export const CrmMaintenancePageSchema = z.object({ rows: z.array(CrmMaintenanceRecipeSchema).max(30),
  total: z.number().int().safe().nonnegative(), worker, eventHandoff: z.enum(["configured", "unavailable"]) }).strict();
export const CrmMaintenanceReadSchema = z.object({ recipe: CrmMaintenanceRecipeSchema, worker,
  eventHandoff: z.enum(["configured", "unavailable"]) }).strict();
export const CrmMaintenanceOptionsSchema = z.object({ sources: z.array(z.object({ id: CrmIdSchema, name }).strict()).max(100),
  pipelineVersion: CrmRevisionSchema, stages: z.array(z.object({ id: CrmIdSchema, name: z.string().min(1).max(80) }).strict()).max(30) }).strict();
export const CrmMaintenanceBasisSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("created"), eventId: z.string().min(1).max(128), at }).strict(),
  z.object({ kind: z.literal("task"), id: CrmIdSchema, scheduleRevision: CrmRevisionSchema, at }).strict(),
  z.object({ kind: z.literal("contact"), baselineAt: at, lastContact: CrmSegmentContactBasisSchema.nullable() }).strict(),
  z.object({ kind: z.literal("stage"), opportunityId: CrmIdSchema, stageId: CrmIdSchema, pipelineVersion: CrmRevisionSchema, at }).strict(),
  z.object({ kind: z.literal("win"), opportunityId: CrmIdSchema, closeId: CrmIdSchema, at }).strict(),
  z.object({ kind: z.literal("renewal"), id: CrmIdSchema, revision: CrmRevisionSchema, at }).strict()
]);
export type CrmMaintenanceBasis = z.infer<typeof CrmMaintenanceBasisSchema>;
export const CrmMaintenanceMatchSchema = z.object({ customerId: CrmIdSchema, customerRevision: CrmRevisionSchema,
  name: z.string().min(1).max(160), basis: CrmMaintenanceBasisSchema, basisHash: hash }).strict();
export type CrmMaintenanceMatch = z.infer<typeof CrmMaintenanceMatchSchema>;
export const CrmMaintenancePreviewSchema = z.object({ rows: z.array(CrmMaintenanceMatchSchema).max(100),
  observedAt: at, definitionHash: hash, total: z.number().int().min(0).max(100), futureEventsOnly: z.boolean() }).strict();
export const CrmMaintenanceTriggerSchema = z.object({ id: CrmIdSchema, recipeId: CrmIdSchema, version: CrmRevisionSchema,
  ownerId: CrmMemberIdSchema, customerId: CrmIdSchema, customerRevision: CrmRevisionSchema, revision: CrmRevisionSchema,
  basis: CrmMaintenanceBasisSchema, basisHash: hash, state: z.enum(["pending", "exited"]),
  evaluationId: CrmIdSchema, enteredAt: at, exitedAt: at.nullable() }).strict();
export type CrmMaintenanceTrigger = z.infer<typeof CrmMaintenanceTriggerSchema>;
export const CrmMaintenanceTriggerQuerySchema = CrmMaintenanceQuerySchema.extend({ includeExited: z.boolean().default(false) });
export const CrmMaintenanceTriggerPageSchema = z.object({ rows: z.array(CrmMaintenanceTriggerSchema.extend({ name: z.string().min(1).max(160),
  currentlyMatches: z.boolean() })).max(30), total: z.number().int().safe().nonnegative(), observedAt: at, version: CrmRevisionSchema.nullable() }).strict();
export const CrmMaintenanceEvaluationSchema = z.object({ id: CrmIdSchema, recipeId: CrmIdSchema, version: CrmRevisionSchema,
  ownerId: CrmMemberIdSchema, operationId: CrmIdSchema, actionKey: z.string().regex(/^automation:[a-f0-9]{64}$(?![\s\S])/),
  executionId: z.string().min(1).max(191), eventId: z.string().min(1).max(128).nullable(), observedAt: at,
  entered: z.number().int().min(0).max(100), exited: z.number().int().min(0).max(1000), matched: z.number().int().min(0).max(100) }).strict();
export type CrmMaintenanceEvaluation = z.infer<typeof CrmMaintenanceEvaluationSchema>;

export const CrmMaintenanceDueDateFieldsSchema = z.object({ title: z.string().trim().min(1).max(160), expiresAt: at,
  source: z.string().trim().min(1).max(120), note: reason, verification: z.enum(["reported", "verified"]) }).strict();
export const SaveCrmMaintenanceDueDateSchema = CrmMaintenanceDueDateFieldsSchema.extend({ operationId: CrmIdSchema,
  expectedRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER), reason });
export const RevokeCrmMaintenanceDueDateSchema = command;
export const CrmMaintenanceDueDateSchema = CrmMaintenanceDueDateFieldsSchema.extend({ id: CrmIdSchema, customerId: CrmIdSchema,
  ownerId: CrmMemberIdSchema, revision: CrmRevisionSchema, revoked: z.boolean(), createdAt: at, updatedAt: at }).strict();
export type CrmMaintenanceDueDate = z.infer<typeof CrmMaintenanceDueDateSchema>;
export const CrmMaintenanceDueDateReceiptSchema = z.object({ operationId: CrmIdSchema, customerId: CrmIdSchema,
  dueDateId: CrmIdSchema, revision: CrmRevisionSchema, action: z.enum(["saved", "revoked"]) }).strict();
export type CrmMaintenanceDueDateReceipt = z.infer<typeof CrmMaintenanceDueDateReceiptSchema>;
export const CrmMaintenanceDueDateReceiptLookupSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("recorded"), receipt: CrmMaintenanceDueDateReceiptSchema }).strict(), z.object({ status: z.literal("unavailable") }).strict()
]);
export const CrmMaintenanceDueDateListSchema = z.object({ rows: z.array(CrmMaintenanceDueDateSchema).max(20) }).strict();
export const CrmMaintenanceDueDateVersionSchema = z.object({ date: CrmMaintenanceDueDateSchema,
  actorId: CrmMemberIdSchema, at, reason }).strict();
export const CrmMaintenanceDueDateHistorySchema = z.object({ rows: z.array(CrmMaintenanceDueDateVersionSchema).max(30), total: z.number().int().min(1).max(1000) }).strict();
export const CRM_MAINTENANCE_PERMISSIONS = [
  { resource: "maintenance", action: "read", name: "读取本人维护配方及当前获权触发依据" },
  { resource: "maintenance", action: "manage", name: "维护本人受控客户维护配方" },
  { resource: "maintenance", action: "publish", name: "发布或停用本人事件和时间维护委托" },
  { resource: "maintenance", action: "run", name: "委托原执行者核定本人客户维护触发" },
  { resource: "maintenance-date", action: "read", name: "读取本人客户有来源的续约到期依据" },
  { resource: "maintenance-date", action: "manage", name: "保存或撤销本人客户有审计的到期依据" }
] as const;
