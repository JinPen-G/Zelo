/** 管理文档与签名原文均从正式Webhook合同投影，接收成功只表示持久接收。 */
import { coreOpenApiSchema } from "@rental-os/core-contracts";
import { z } from "zod";
import { WEBHOOK_REQUEST_SCHEMAS, WebhookIdSchema, WebhookEnvelopeSchema, WebhookReceiptSchema, WebhookPayloadValueSchema,
  WebhookCoreEventSchema, WebhookPlatformEventSchema, WebhookCoreSubscriptionSchema,
  WebhookPlatformSubscriptionSchema } from "@rental-os/core-contracts/external-webhooks";
import { WEBHOOK_MANAGEMENT_PATH, WEBHOOK_RECEIVER_PATH, WEBHOOK_SUMMARY_SCHEMAS } from "@rental-os/platform-contracts/external-webhooks";
import { SERVICE_IDENTITIES_PERMISSION } from "@rental-os/platform-contracts/service-identities";
import { WEBHOOK_HTTP_OPERATIONS } from "./webhook-http";
export function createWebhooksOpenApi<T extends { paths: Record<string, Record<string, unknown>>;
  components: { schemas: Record<string, unknown> } }>(document: T): T {
  const result = structuredClone(document);
  for (const [name, schema] of Object.entries({ ...WEBHOOK_REQUEST_SCHEMAS, Receipt: WebhookReceiptSchema })) {
    const key = `Webhook.${name}`; if (result.components.schemas[key]) throw new Error("webhook_openapi_schema_conflict");
    if (name === "Create" || name === "Update") {
      const source = WEBHOOK_REQUEST_SCHEMAS[name], array = source.shape.subscriptions;
      const projected = coreOpenApiSchema(name === "Create" ? WEBHOOK_REQUEST_SCHEMAS.Create.omit({ subscriptions: true })
        : WEBHOOK_REQUEST_SCHEMAS.Update.omit({ subscriptions: true }));
      result.components.schemas[key] = { ...projected, required: [...projected.required as string[], "subscriptions"],
        properties: { ...projected.properties as Record<string, unknown>, subscriptions: { type: "array",
          ...(array._def.minLength ? { minItems: array._def.minLength.value } : {}), maxItems: array._def.maxLength?.value,
          items: { oneOf: [WebhookCoreSubscriptionSchema, WebhookPlatformSubscriptionSchema].map(coreOpenApiSchema) } } } };
    } else result.components.schemas[key] = coreOpenApiSchema(schema);
  }
  // 通用转换器不接受任意Record；这里只将已授权事件字段的标量字典按同源值合同明确投影。
  const envelope = coreOpenApiSchema(WebhookEnvelopeSchema.omit({ event: true }));
  if (result.components.schemas["Webhook.Envelope"]) throw new Error("webhook_openapi_schema_conflict");
  const scalar = { nullable: true, anyOf: WebhookPayloadValueSchema.options.filter(value => !(value instanceof z.ZodNull)).map(coreOpenApiSchema) };
  const variants = [WebhookCoreEventSchema.omit({ payload: true }), WebhookPlatformEventSchema.omit({ payload: true })].map(schema => {
    const event = coreOpenApiSchema(schema);
    return { ...event, required: [...(event.required as string[]), "payload"],
      properties: { ...event.properties as Record<string, unknown>, payload: { type: "object", additionalProperties: scalar } } };
  });
  result.components.schemas["Webhook.Envelope"] = { ...envelope, required: [...(envelope.required as string[]), "event"],
    properties: { ...envelope.properties as Record<string, unknown>, event: { oneOf: variants } } };
  for (const [name, schema] of Object.entries(WEBHOOK_SUMMARY_SCHEMAS)) {
    if (result.components.schemas[`Webhook.${name}`]) throw new Error("webhook_openapi_schema_conflict");
    result.components.schemas[`Webhook.${name}`] = structuredClone(schema);
  }
  for (const op of WEBHOOK_HTTP_OPERATIONS) {
    const path = `/api${WEBHOOK_MANAGEMENT_PATH}${op.suffix}`, method = op.method.toLowerCase(); result.paths[path] ??= {};
    if (result.paths[path][method]) throw new Error("webhook_openapi_path_conflict");
    const summary = op.method === "GET" && /^\/(deliveries|receipts)(?:\/\{id\})?$/u.test(op.suffix)
      ? { $ref: `#/components/schemas/Webhook.${op.suffix.startsWith("/deliveries") ? "DeliverySummary" : "ReceiptSummary"}` } : undefined;
    const data = op.suffix.includes("{id}") ? summary : { type: "object", required: ["items", "nextCursor"], additionalProperties: false,
      properties: { items: { type: "array", items: summary }, nextCursor: { ...coreOpenApiSchema(WebhookIdSchema), nullable: true } } };
    result.paths[path][method] = { tags: ["Webhook"], security: [{ bearerAuth: [] }], "x-audience": "operator",
      "x-permissions": [SERVICE_IDENTITIES_PERMISSION], parameters: op.suffix.includes("{id}")
        ? [{ name: "id", in: "path", required: true, schema: coreOpenApiSchema(WebhookIdSchema) }]
        : op.request === "Query" ? [{ name: "cursor", in: "query", schema: coreOpenApiSchema(WebhookIdSchema) }] : [],
      ...(op.request && op.request !== "Query" ? { requestBody: { required: true, content: { "application/json": { schema: { $ref: `#/components/schemas/Webhook.${op.request}` } } } } } : {}),
      responses: { [op.method === "POST" ? "201" : "200"]: { description: summary ? "原响应信封data中的管理投影；不读取业务正文、密钥或原结果引用，不推进投递/业务。" : "原响应信封；密钥仅创建/轮换成功时返回一次",
        ...(summary ? { content: { "application/json": { schema: { type: "object", required: ["data"], properties: { data } } } } } : {}) },
        "400": { description: "输入无效" }, "401": { description: "原人类会话无效" }, "403": { description: "当前管理或服务范围不足" },
        ...(summary && op.suffix.includes("{id}") ? { "404": { description: "原记录不存在或不属于当前受权租户" } } : {}),
        "409": { description: "版本、时效或容量冲突" } } };
  }
  const path = `/api${WEBHOOK_RECEIVER_PATH}/{id}`;
  if (result.paths[path]) throw new Error("webhook_openapi_path_conflict");
  result.paths[path] = {};
  for (const method of ["get", "post"]) result.paths[path][method] = { tags: ["Webhook"], security: [], "x-authentication": "zelo-webhook-1-hmac-sha256",
    description: method === "post" ? "签名覆盖原始JSON字节；只持久接收，业务状态另读原结果。" : "以原事件/投递/连接版本签名查询空正文；不触发业务。",
    parameters: [{ name: "id", in: "path", required: true, schema: coreOpenApiSchema(WebhookIdSchema) },
      ...["key-id", "timestamp", "delivery-id", "event-id", "connection-id", "target-version", "signature"].map(name =>
        ({ name: `x-zelo-${name}`, in: "header", required: true, schema: { type: "string", maxLength: 200 } }))],
    ...(method === "post" ? { requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/Webhook.Envelope" } } } } } : {}),
    responses: { [method === "post" ? "201" : "200"]: { description: "原协议回执；未知查询返回state=unknown/receipt=null，不表示可重发",
      content: { "application/json": { schema: method === "post" ? { $ref: "#/components/schemas/Webhook.Receipt" }
        : { oneOf: [{ $ref: "#/components/schemas/Webhook.Receipt" }, { type: "object", properties: { state: { type: "string", enum: ["unknown"] }, receipt: { nullable: true, enum: [null] } }, required: ["state", "receipt"], additionalProperties: false }] } } } },
      "400": { description: "输入或原字节缺失" }, "401": { description: "签名、时效、密钥或来源不匹配" },
      "403": { description: "当前服务/对象/字段权不足" }, "409": { description: "原事件身份与字节冲突" }, "429": { description: "请求超过限流" } } };
  return result;
}
