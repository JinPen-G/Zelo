/** 版本化Webhook只声明原事件选择与固定连接器入口。接收回执不是业务完成，未知结果只能读原键。
 * 原始字节签名由server实现；不以页面输入声明新的执行代码或原业务事实。 */
import { z } from "zod";
import { CoreIdSchema } from "./manifest";
import { CoreEventNameSchema, CoreEventFieldNameSchema, CoreEventIdSchema } from "./events";
import { ServiceIdentityIdSchema } from "./service-identities";
import { PLATFORM_EVENT_FORMAT, PlatformEventSourceSchema } from "./platform-events";

export const WEBHOOK_FORMAT = "zelo-webhook-1" as const;
export const WebhookIdSchema = z.string().length(36).uuid();
export const WebhookCoreSubscriptionSchema = z.object({ coreId: CoreIdSchema, type: CoreEventNameSchema,
  version: z.number().int().min(1).max(65535), fields: z.array(CoreEventFieldNameSchema).max(32) }).strict();
export const WebhookPlatformSubscriptionSchema = WebhookCoreSubscriptionSchema.omit({ coreId: true })
  .extend({ format: z.literal(PLATFORM_EVENT_FORMAT), source: PlatformEventSourceSchema }).strict();
export const WebhookSubscriptionSchema = z.union([WebhookCoreSubscriptionSchema, WebhookPlatformSubscriptionSchema]);
export type WebhookSubscription = z.infer<typeof WebhookSubscriptionSchema>;
/** 内部分组不改变Core原wire，也不能把platform索引交给Core授权。 */
export function webhookEventSource(value: { coreId: string } | { source: string }): string {
  return "source" in value ? `platform:${value.source}` : `core:${value.coreId}`;
}
export const WebhookConnectionDefinitionSchema = z.object({
  name: z.string().trim().min(1).max(100), serviceId: ServiceIdentityIdSchema,
  connectorId: CoreEventNameSchema, connectorVersion: z.number().int().min(1).max(65535),
  direction: z.enum(["inbound", "outbound"]),
  /** 接收型不需要远端地址；目标验证由宿主和专用传输实施。 */
  target: z.string().url().max(2048).nullable(),
  /** 入站显式绑定发送方逻辑连接及目标版；不能把路径id当成发送方权限。 */
  sourceConnectionId: WebhookIdSchema.nullable(), sourceVersion: z.number().int().positive().nullable(),
  subscriptions: z.array(WebhookSubscriptionSchema).max(20),
  maxAttempts: z.number().int().min(1).max(5),
  backoffSeconds: z.number().int().min(1).max(3600),
  lifetimeSeconds: z.number().int().min(60).max(604800)
}).strict();
export type WebhookConnectionDefinition = z.infer<typeof WebhookConnectionDefinitionSchema>;
export const WebhookPayloadValueSchema = z.union([z.string().max(2000), z.number().finite(), z.boolean(), z.null()]);
export const WebhookCoreEventSchema = z.object({ coreId: CoreIdSchema, type: CoreEventNameSchema, version: z.number().int().positive(),
  object: z.object({ type: CoreEventNameSchema, id: z.string().min(1).max(191), revision: z.string().min(1).max(128) }).strict(),
  payload: z.record(WebhookPayloadValueSchema) }).strict();
export const WebhookPlatformEventSchema = WebhookCoreEventSchema.omit({ coreId: true })
  .extend({ format: z.literal(PLATFORM_EVENT_FORMAT), source: PlatformEventSourceSchema }).strict();
export const WebhookEnvelopeSchema = z.object({ format: z.literal(WEBHOOK_FORMAT),
  deliveryId: WebhookIdSchema, eventId: CoreEventIdSchema, connectionId: WebhookIdSchema,
  targetVersion: z.number().int().positive(), occurredAt: z.string().datetime({ precision: 3 }),
  event: z.union([WebhookCoreEventSchema, WebhookPlatformEventSchema])
}).strict();
export type WebhookEnvelope = z.infer<typeof WebhookEnvelopeSchema>;
export const WebhookReceiptSchema = z.object({ format: z.literal(WEBHOOK_FORMAT),
  receiptId: WebhookIdSchema, deliveryId: WebhookIdSchema, eventId: CoreEventIdSchema,
  acceptance: z.enum(["accepted", "rejected"]),
  business: z.enum(["pending", "succeeded", "failed", "unknown", "denied"]),
  originalKey: z.string().min(1).max(191), resultReference: z.object({ type: z.string().min(1).max(80), id: z.string().min(1).max(191) }).strict().nullable()
}).strict();
export type WebhookReceipt = z.infer<typeof WebhookReceiptSchema>;
export const WEBHOOK_REQUEST_SCHEMAS = {
  Create: WebhookConnectionDefinitionSchema,
  Update: WebhookConnectionDefinitionSchema.extend({ revision: z.number().int().positive() }).strict(),
  Enable: z.object({ revision: z.number().int().positive(), enabled: z.boolean() }).strict(),
  Rotate: z.object({ revision: z.number().int().positive(), overlapSeconds: z.number().int().min(0).max(600) }).strict(),
  ImportKey: z.object({ revision: z.number().int().positive(), overlapSeconds: z.number().int().min(0).max(600),
    key: z.object({ id: WebhookIdSchema, secret: z.string().length(43).regex(/^[A-Za-z0-9_-]{43}$/) }).strict() }).strict(),
  Advance: z.object({ limit: z.number().int().min(1).max(20) }).strict(),
  Query: z.object({ cursor: WebhookIdSchema.optional() }).strict(),
  Empty: z.object({}).strict()
} as const;
