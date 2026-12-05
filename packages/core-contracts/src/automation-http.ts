/** 自动化管理输入与同源OpenAPI投影。仅补本合同的有限union/record/null，不放宽公共严格转换器。 */
import { z } from "zod";
import { coreOpenApiSchema } from "./schema";
import { AutomationRuleDefinitionSchema, AutomationScheduleSchema } from "./automation";
import { CoreEventIdSchema } from "./events";

export const AutomationRuleIdSchema = z.string().regex(/^rule_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$(?![\s\S])/);
export const AutomationExecutionIdSchema = z.string().regex(/^auto_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$(?![\s\S])/);
const revision = z.number().int().min(1).max(2_000_000_000);
const hash = z.string().length(64).regex(/^[a-f0-9]+$(?![\s\S])/);
const notificationId = z.string().regex(/^automation_[a-f0-9]{64}$(?![\s\S])/);
export const PersonalInboxPageSchema = z.object({ rows: z.array(z.object({ id: notificationId,
  title: z.string().min(1).max(100), text: z.string().min(1).max(1000), sentAt: z.string().datetime({ precision: 3 }) }).strict()).max(50),
  nextCursor: notificationId.nullable() }).strict();
export const PersonalInboxOperationIdSchema = z.string().uuid().regex(/^[a-f0-9-]+$(?![\s\S])/);
export const PersonalInboxCursorSchema = z.object({ sentAt: z.string().datetime({ precision: 3 }), id: notificationId }).strict();
export const PersonalInboxStateSchema = z.object({ id: notificationId, read: z.boolean(), archived: z.boolean(),
  revision: z.number().int().min(0).max(2_000_000_000) }).strict();
export const PersonalInboxQuerySchema = z.object({ view: z.enum(["inbox", "unread", "archived"]),
  cursor: PersonalInboxCursorSchema.optional() }).strict();
export const PersonalInboxStatePageSchema = z.object({ rows: z.array(PersonalInboxPageSchema.shape.rows.element.extend({
  read: z.boolean(), archived: z.boolean(), revision: PersonalInboxStateSchema.shape.revision }).strict()).max(50),
  nextCursor: PersonalInboxCursorSchema.nullable() }).strict();
export const PersonalInboxCommandSchema = z.object({ operationId: PersonalInboxOperationIdSchema, notificationId,
  expectedRevision: z.number().int().min(0).max(1_999_999_999), action: z.enum(["read", "unread", "archive", "restore"]) }).strict();
export const PersonalInboxReceiptSchema = PersonalInboxCommandSchema.extend({ outcome: z.enum(["applied", "conflict", "stopped"]),
  state: PersonalInboxStateSchema.nullable(), recordedAt: z.string().datetime({ precision: 3 }) }).strict();
export const PersonalInboxResultSchema = z.union([
  z.object({ status: z.literal("observed"), receipt: PersonalInboxReceiptSchema }).strict(),
  z.object({ status: z.literal("not_observed"), operationId: PersonalInboxOperationIdSchema }).strict()
]);
export type PersonalInboxQuery = z.infer<typeof PersonalInboxQuerySchema>;
export type PersonalInboxCommand = z.infer<typeof PersonalInboxCommandSchema>;
export type PersonalInboxReceipt = z.infer<typeof PersonalInboxReceiptSchema>;
/** 停用是止损控制；当前定义不可读时也不能借响应取得草稿/条件/动作字面值。 */
export const AutomationRuleDisabledSchema = z.object({ id: AutomationRuleIdSchema, revision,
  enabled: z.literal(false), publishedVersion: z.number().int().min(1).max(1000).nullable() }).strict();
export const AUTOMATION_REQUEST_SCHEMAS = {
  Definition: AutomationRuleDefinitionSchema,
  Create: z.object({ definition: AutomationRuleDefinitionSchema }).strict(),
  Update: z.object({ revision, definition: AutomationRuleDefinitionSchema }).strict(),
  Publish: z.object({ revision, hash }).strict(),
  Disable: z.object({ revision }).strict(),
  Preview: z.object({ schedule: AutomationScheduleSchema, after: z.string().datetime({ precision: 3 }),
    through: z.string().datetime({ precision: 3 }) }).strict(),
  Pause: z.object({ paused: z.boolean() }).strict(),
  Advance: z.object({ limit: z.number().int().min(1).max(20) }).strict(),
  Reprocess: z.object({ requestId: z.string().length(36).regex(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$(?![\s\S])/),
    version: revision, definitionHash: hash }).strict(),
  RulesQuery: z.object({ cursor: AutomationRuleIdSchema.optional() }).strict(),
  EventsQuery: z.object({ cursor: CoreEventIdSchema.optional() }).strict(),
  ExecutionsQuery: z.object({ cursor: AutomationExecutionIdSchema.optional(), ruleId: AutomationRuleIdSchema.optional() }).strict(),
  InboxQuery: z.object({ cursor: notificationId.optional() }).strict(),
  Empty: z.object({}).strict()
} as const;

export function automationOpenApiSchema(schema: z.ZodTypeAny): Record<string, unknown> {
  if (schema instanceof z.ZodUnion) {
    const options = schema.options as z.ZodTypeAny[];
    const nullable = options.some(option => option instanceof z.ZodNull);
    return { anyOf: options.filter(option => !(option instanceof z.ZodNull)).map(automationOpenApiSchema), ...(nullable ? { nullable: true } : {}) };
  }
  if (schema instanceof z.ZodRecord) return { type: "object", additionalProperties: automationOpenApiSchema(schema._def.valueType) };
  if (schema instanceof z.ZodOptional) return automationOpenApiSchema(schema.unwrap());
  if (schema instanceof z.ZodNullable) return { ...automationOpenApiSchema(schema.unwrap()), nullable: true };
  if (schema instanceof z.ZodObject) {
    if (!(schema._def.catchall instanceof z.ZodNever) || schema._def.unknownKeys !== "strict") throw new Error("automation_http_object_invalid");
    const entries = Object.entries(schema.shape) as Array<[string, z.ZodTypeAny]>;
    return { type: "object", properties: Object.fromEntries(entries.map(([key, value]) => [key, automationOpenApiSchema(value)])),
      required: entries.filter(([, value]) => !(value instanceof z.ZodOptional)).map(([key]) => key), additionalProperties: false };
  }
  if (schema instanceof z.ZodArray) return { type: "array", items: automationOpenApiSchema(schema.element),
    ...(schema._def.minLength ? { minItems: schema._def.minLength.value } : {}),
    ...(schema._def.maxLength ? { maxItems: schema._def.maxLength.value } : {}) };
  if (schema instanceof z.ZodDiscriminatedUnion) return { oneOf: schema.options.map((value: z.ZodTypeAny) => automationOpenApiSchema(value)),
    discriminator: { propertyName: schema.discriminator } };
  return coreOpenApiSchema(schema);
}
