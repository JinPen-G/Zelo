/** 构件HTTP的同源schema/政策/OpenAPI声明，不加载服务器或执行动作。 */
import { z } from "zod";
import { CoreHttpContributionSchema } from "./http";
import { coreOpenApiSchema } from "./schema";
import type { CoreOpenApiContribution } from "./openapi";
import { ActionInputSchema, BatchConfirmationSchema, BulkPreviewSchema, BusinessCommentSchema, BusinessIdSchema, BusinessQuerySchema, BusinessRevisionSchema, BusinessViewSchema, ExtensionDefinitionSchema, ImportPreviewSchema, BusinessValuesSchema, BusinessFieldSchema, BusinessObjectSchema, BusinessRecordSchema, RowOutcomeSchema, type BusinessObject } from "./business-components";
const empty = z.object({}).strict(), id = z.object({ id: BusinessIdSchema }).strict(), format = z.enum(["csv", "xlsx"]);
const object = z.object({ objectId: BusinessIdSchema }).strict();
const session = object.extend({ sessionId: BusinessIdSchema });
/** 翻页位置不包含正文或业务对象，也不授予读取权；每页仍核当前收件人和对象。 */
export const BusinessMentionCursorSchema = z.object({ createdAt: z.string().datetime({ precision: 3 }),
  id: z.string().regex(/^bcn_[a-f0-9]{48}$/) }).strict();
export const BusinessMentionPageInputSchema = z.object({ cursor: BusinessMentionCursorSchema.optional() }).strict();
export const BusinessMentionSchema = z.object({ id: BusinessIdSchema, objectId: BusinessIdSchema, commentId: BusinessIdSchema,
  revision: BusinessRevisionSchema, recipientId: BusinessIdSchema, text: z.string().max(4000), updatedAt: z.string().datetime() });
export const BusinessMentionPageSchema = z.object({ items: z.array(BusinessMentionSchema).max(50),
  nextCursor: BusinessMentionCursorSchema.nullable() }).strict();
export type BusinessMentionCursor = z.infer<typeof BusinessMentionCursorSchema>;
export type BusinessMentionPage = z.infer<typeof BusinessMentionPageSchema>;
const definition = z.object({ expectedRevision: BusinessRevisionSchema, definition: ExtensionDefinitionSchema,
  migration: z.array(z.object({ objectId: BusinessIdSchema, expectedRevision: BusinessRevisionSchema, values: BusinessValuesSchema }).strict()).max(500).default([]) }).strict();
const declarations = {
  describe: { summary: "读取当前受权对象/字段及动作", input: empty },
  query: { summary: "服务端筛选排序分页", input: BusinessQuerySchema },
  get: { summary: "读取当前受权对象详情", input: id },
  execute: { summary: "调用Core正式动作", input: ActionInputSchema },
  receipt: { summary: "读取原动作收据", input: id, receipt: true },
  views: { summary: "读取个人和受权共享视图", input: empty },
  "save-view": { summary: "保存本人或共享视图", input: z.object({ id: BusinessIdSchema, expectedRevision: BusinessRevisionSchema, view: BusinessViewSchema }).strict() },
  "preview-definition": { summary: "预览扩展定义和迁移影响", input: definition },
  "save-definition": { summary: "按原预览保存定义新版本", input: definition.extend({ digest: z.string().regex(/^[a-f0-9]{64}$/) }) },
  history: { summary: "读取受权字段历史版本", input: z.object({ kind: z.enum(["definition", "values"]), id: BusinessIdSchema, offset: z.number().int().min(0).max(100000).optional() }).strict() },
  "import-template": { summary: "下载当前受权字段模板", input: z.object({ format }).strict() },
  "preview-import": { summary: "文件映射与只读逐行预览", input: ImportPreviewSchema },
  "preview-bulk": { summary: "Core批量动作预览", input: BulkPreviewSchema },
  "confirm-batch": { summary: "复核原预览并确认批次", input: BatchConfirmationSchema },
  "advance-batch": { summary: "显式继续未派发行", input: id },
  "read-batch": { summary: "重开原批次并只读核对unknown", input: id, receipt: true },
  batches: { summary: "读取最近本人原批次引用", input: empty, receipt: true },
  "cancel-batch": { summary: "取消尚未提交行", input: id, receipt: true },
  "batch-results": { summary: "下载原批次逐行结果", input: id, receipt: true },
  "create-export": { summary: "按筛选/选择和当前权限生成截点导出", input: z.object({ operationId: BusinessIdSchema, query: BusinessQuerySchema,
    selected: z.array(BusinessIdSchema).min(1).max(5000).optional() }).strict() },
  "download-export": { summary: "复核当前对象与字段权后交付导出字节", input: id.extend({ format }) },
  comments: { summary: "读取受权对象评论", input: object },
  mentions: { summary: "按当前接收者与对象ACL读取站内提及", input: empty },
  "mention-page": { summary: "按稳定位置分页读取本人当前受权提及，空页可继续", input: BusinessMentionPageInputSchema },
  "save-comment": { summary: "保存评论及审计历史", input: object.extend({ id: BusinessIdSchema, operationId: BusinessIdSchema, expectedRevision: BusinessRevisionSchema,
    comment: BusinessCommentSchema, deleted: z.boolean().default(false) }) },
  "comment-receipt": { summary: "按原键读取评论版本结果", input: object.extend({ id: BusinessIdSchema, operationId: BusinessIdSchema, revision: BusinessRevisionSchema }), receipt: true },
  "comment-history": { summary: "读取本人或可管理的评论历史", input: object.extend({ id: BusinessIdSchema }) },
  attachments: { summary: "读取对象附件绑定", input: object },
  "create-upload": { summary: "沿原文件应用准备上传", input: object.extend({ operationId: BusinessIdSchema, fileName: z.string().min(1).max(160),
    mimeType: z.string().min(1).max(100), sizeBytes: z.number().int().positive().max(20 * 1024 * 1024) }) },
  "upload-receipt": { summary: "读取原上传会话与冻结结果", input: session, receipt: true },
  "upload-key": { summary: "按原创建键查上传会话", input: object.extend({ operationId: BusinessIdSchema }), receipt: true },
  "complete-upload": { summary: "沿原会话冻结并绑定文件", input: session },
  "download-attachment": { summary: "复核对象与原绑定后下载", input: object.extend({ id: BusinessIdSchema }) },
  "unbind-attachment": { summary: "解除对象文件绑定并保留历史", input: object.extend({ id: BusinessIdSchema, expectedRevision: BusinessRevisionSchema }) }
  ,"recycle-attachment": { summary: "沿原清理账回收已解绑附件", input: object.extend({ id: BusinessIdSchema }) }
} as const;
const state = (value: z.ZodTypeAny) => z.object({ id: BusinessIdSchema, revision: BusinessRevisionSchema, ownerId: BusinessIdSchema,
  updatedAt: z.string().datetime(), value }).passthrough();
const comment = z.object({ objectId: BusinessIdSchema, authorId: BusinessIdSchema, operationId: BusinessIdSchema,
  text: z.string().max(4000), mentions: z.array(BusinessIdSchema).max(10), deleted: z.boolean() }).strict();
const attachment = z.object({ objectId: BusinessIdSchema, fileAssetId: BusinessIdSchema, name: z.string(), mimeType: z.string(),
  size: z.number(), state: z.enum(["bound", "unbound"]) }).strict();
const download = z.object({ filename: z.string(), content: z.string() }).passthrough();
const batch = z.object({ id: BusinessIdSchema, revision: BusinessRevisionSchema, state: z.enum(["preview", "running", "complete", "cancelled"]),
  digest: z.string(), expiresAt: z.string().datetime(), rows: z.array(RowOutcomeSchema.extend({ values: BusinessValuesSchema.optional() })).max(500) }).strict();
const upload = z.object({ sessionId: BusinessIdSchema, fileAssetId: BusinessIdSchema, provider: z.string(), mode: z.enum(["provider", "simulation"]),
  status: z.string(), uploadUrl: z.string().optional(), uploadHeaders: z.record(z.string()).optional(), expiresAt: z.string().datetime() }).strict();
const receipt = z.object({ operationId: BusinessIdSchema, record: BusinessRecordSchema.optional() }).strict();
const outputs: Record<keyof typeof declarations, z.ZodTypeAny> = {
  describe: BusinessObjectSchema.innerType().omit({ permissions: true, fields: true }).extend({ fields: z.array(BusinessFieldSchema).max(64),
    defaultColumns: z.array(z.string()).max(64),
    permissions: z.record(z.boolean()), definitionRevision: BusinessRevisionSchema, writableFields: z.array(z.string()), configuredFields: z.array(BusinessFieldSchema).optional() }),
  query: z.object({ rows: z.array(BusinessRecordSchema).max(100), total: z.number().int().nonnegative(), definitionRevision: BusinessRevisionSchema }),
  get: BusinessRecordSchema, execute: receipt,
  receipt: receipt.extend({ status: z.enum(["recorded", "unavailable"]) }),
  views: z.array(z.object({ id: BusinessIdSchema, revision: BusinessRevisionSchema, own: z.boolean(), name: z.string(),
    status: z.enum(["ready", "repair_required"]), visibility: z.enum(["personal", "shared"]).optional(), query: BusinessViewSchema.shape.query.optional() }).strict()).max(50),
  "save-view": state(BusinessViewSchema),
  "preview-definition": z.object({ digest: z.string(), affected: z.number().int(), errors: z.array(z.object({ objectId: BusinessIdSchema, fields: z.array(z.string()) })) }),
  "save-definition": state(ExtensionDefinitionSchema),
  history: z.array(state(z.union([ExtensionDefinitionSchema, z.object({ definitionRevision: BusinessRevisionSchema,
    values: BusinessValuesSchema, fields: z.array(BusinessFieldSchema).optional() })]))).max(100),
  "import-template": download, "preview-import": batch, "preview-bulk": batch, "confirm-batch": batch, "advance-batch": batch,
  "read-batch": batch, "cancel-batch": batch, "batch-results": download,
  batches: z.array(z.object({ id: BusinessIdSchema, revision: BusinessRevisionSchema, state: z.string(), updatedAt: z.string().datetime() })).max(100),
  "create-export": z.object({ id: BusinessIdSchema, revision: BusinessRevisionSchema, count: z.number().int(), digest: z.string(), cutoff: z.string().datetime(), expiresAt: z.string().datetime() }),
  "download-export": download, comments: z.array(state(comment)).max(200), "save-comment": state(comment), "comment-history": z.array(state(comment)).max(100),
  "comment-receipt": z.object({ status: z.enum(["recorded", "unavailable"]), operationId: BusinessIdSchema, comment: state(comment).optional() }),
  mentions: z.array(BusinessMentionSchema).max(100),
  "mention-page": BusinessMentionPageSchema,
  attachments: z.array(state(attachment)).max(200), "unbind-attachment": state(attachment),
  "create-upload": upload, "upload-receipt": upload, "upload-key": upload,
  "complete-upload": z.object({ id: BusinessIdSchema, fileName: z.string(), mimeType: z.string(), sizeBytes: z.number(), status: z.string() }).passthrough(),
  "download-attachment": z.object({ fileAssetId: BusinessIdSchema, provider: z.string(), mode: z.enum(["provider", "simulation"]), downloadUrl: z.string(), expiresAt: z.string().datetime().optional() }),
  "recycle-attachment": z.object({ fileAssetId: BusinessIdSchema, status: z.literal("deleted") })
};
export const BUSINESS_HTTP = Object.fromEntries(Object.entries(declarations).map(([key, route]) => [key,
  { ...route, output: outputs[key as keyof typeof declarations] }])) as { [Key in keyof typeof declarations]: typeof declarations[Key] & { output: z.ZodTypeAny } };
/** 关闭评论后仅允许删除已有评论；是否存在及当前操作者权限仍由原服务核实。 */
export function businessCommentInput(object: Pick<BusinessObject, "comments">) {
  return object.comments ? declarations["save-comment"].input : declarations["save-comment"].input.extend({ deleted: z.literal(true) });
}
/** 能力关闭阻止新写入，保留原结果、历史和文件善后入口；不授予绕过当前ACL的恢复权。 */
export function businessHttpOperations(object: Pick<BusinessObject, "comments" | "attachments">): Partial<Record<keyof typeof BUSINESS_HTTP,
  { summary: string; input: z.ZodTypeAny; output: z.ZodTypeAny; receipt?: true }>> {
  return Object.fromEntries(Object.entries(BUSINESS_HTTP)
    .filter(([id]) => id !== "create-upload" || object.attachments)
    .map(([id, route]) => [id, id === "save-comment" ? { ...route, input: businessCommentInput(object),
      summary: object.comments ? route.summary : "仅删除已有评论并保留审计历史" } : route]));
}
export function createBusinessHttpContribution(object: BusinessObject) {
  const [, resource, action] = object.permissions.read.split(":");
  return CoreHttpContributionSchema.parse({ coreId: object.coreId, implementationVersion: object.version,
    routes: Object.entries(businessHttpOperations(object)).map(([id, route]) => ({ id: `bc-${object.id}-${id}`, method: "POST",
      path: `/components/${object.id}/${id}`, audiences: ["operator"], permissions: [{ resource, action }],
      purpose: "receipt" in route ? "original_receipt" : "business", startsNewBusiness: false })) });
}
export function createBusinessOpenApi(object: BusinessObject): CoreOpenApiContribution {
  const paths: CoreOpenApiContribution["paths"] = {}, schemas: CoreOpenApiContribution["schemas"] = {};
  for (const [id, route] of Object.entries(businessHttpOperations(object))) {
    const name = `${object.coreId}.components.${object.id}.${id}`;
    schemas[`${name}.Request`] = businessOpenApiSchema(route.input);
    schemas[`${name}.Response`] = { type: "object", required: ["data", "requestId"], properties: {
      data: businessOpenApiSchema(route.output), requestId: { type: "string" } } };
    paths[`/api/cores/${object.coreId}/components/${object.id}/${id}`] = { post: { operationId: name, summary: route.summary,
      security: [{ bearerAuth: [] }], "x-core-permissions": [object.permissions.read], "x-core-audiences": ["operator"],
      "x-core-purpose": "receipt" in route ? "original_receipt" : "business", "x-core-starts-new-business": false,
      description: "当前主体/Core及对象范围在原事务复验；额外动作/字段权限由正式对象贡献约束。关闭评论后仅可删除已有评论；关闭附件后不创建新上传，保留原会话、绑定与清理接点。写入失应答只查原批次或收据。",
      requestBody: { required: true, content: { "application/json": { schema: { $ref: `#/components/schemas/${name}.Request` } } } },
      responses: { 200: { description: "当前受权结果；原平台data/requestId信封", content: { "application/json": { schema: { $ref: `#/components/schemas/${name}.Response` } } } }, 400: { description: "输入无效" },
        403: { description: "当前权限不足" }, 404: { description: "对象或原结果不可读" }, 409: { description: "版本、预览或原操作冲突" },
        503: { description: "正式参加者不可用，不能自动重发" } } } };
  }
  return { paths, schemas };
}

/** 本命名空间的record/union和有界条件树同源展开；额外服务校验显式保留，不扩改旧schema转换器。 */
export function businessOpenApiSchema(schema: z.ZodTypeAny, depth = 0): Record<string, unknown> {
  if (schema instanceof z.ZodOptional) return businessOpenApiSchema(schema.unwrap(), depth);
  if (schema instanceof z.ZodDefault) return { ...businessOpenApiSchema(schema.removeDefault(), depth), default: schema._def.defaultValue() };
  if (schema instanceof z.ZodEffects) return { ...businessOpenApiSchema(schema.innerType(), depth),
    "x-server-validation": "沿原Zod refinement检查稳定标识、唯一映射、权限命名空间及字段约束" };
  if (schema instanceof z.ZodPipeline) return { ...businessOpenApiSchema(schema._def.out, depth),
    "x-max-filter-nodes": 24, "x-max-filter-depth": 3 };
  if (schema instanceof z.ZodLazy) return depth >= 4 ? { not: {} } : businessOpenApiSchema(schema.schema, depth + 1);
  if (schema instanceof z.ZodUnion) return { anyOf: schema.options.map((value: z.ZodTypeAny) => businessOpenApiSchema(value, depth)) };
  if (schema instanceof z.ZodNull) return { nullable: true, enum: [null] };
  if (schema instanceof z.ZodRecord) return { type: "object", additionalProperties: businessOpenApiSchema(schema._def.valueType, depth),
    "x-key-schema": businessOpenApiSchema(schema._def.keyType, depth) };
  if (schema instanceof z.ZodObject) return { type: "object", additionalProperties: schema._def.unknownKeys === "passthrough",
    properties: Object.fromEntries(Object.entries(schema.shape).map(([key, value]) => [key, businessOpenApiSchema(value as z.ZodTypeAny, depth)])),
    required: Object.entries(schema.shape).filter(([, value]) => !(value as z.ZodTypeAny).isOptional()).map(([key]) => key) };
  if (schema instanceof z.ZodArray) return { type: "array", items: businessOpenApiSchema(schema.element, depth),
    ...(schema._def.minLength ? { minItems: schema._def.minLength.value } : {}), ...(schema._def.maxLength ? { maxItems: schema._def.maxLength.value } : {}) };
  return coreOpenApiSchema(schema);
}
