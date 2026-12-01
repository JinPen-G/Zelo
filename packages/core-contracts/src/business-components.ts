/** 声明式业务对象、字段、查询和持久操作合同。仅描述能力，不授予身份、字段或对象权限。
 * Core 保留业务校验、事务、当前 ACL 和原收据；同一 schema 供服务端与后台表单使用。 */
import { z } from "zod";
import { CoreIdSchema } from "./manifest";

export const BUSINESS_LIMITS = Object.freeze({ fields: 64, extensions: 32, filters: 24, filterDepth: 3,
  page: 100, bulk: 100, importBytes: 2 * 1024 * 1024, importRows: 500, exportRows: 5000,
  workbookBytes: 8 * 1024 * 1024, archiveEntries: 64, columns: 64, cellCharacters: 4000,
  views: 50, comments: 200, retentionHours: 24, concurrency: 1 });
export const BusinessIdSchema = z.string().min(1).max(64).regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$(?![\s\S])/);
export const FieldIdSchema = z.string().min(1).max(48).regex(/^[a-z][a-zA-Z0-9_]*$(?![\s\S])/)
  .refine(value => !["__proto__", "constructor", "prototype"].includes(value));
export const BusinessRevisionSchema = z.number().int().safe().nonnegative();
export const BusinessScalarSchema = z.union([z.string().max(BUSINESS_LIMITS.cellCharacters), z.number().finite(), z.boolean(), z.null()]);
export type BusinessScalar = z.infer<typeof BusinessScalarSchema>;
export const BusinessValuesSchema = z.record(FieldIdSchema, BusinessScalarSchema)
  .refine(value => Object.keys(value).length <= BUSINESS_LIMITS.fields, "字段过多");
export type BusinessValues = z.infer<typeof BusinessValuesSchema>;
const permission = z.string().min(3).max(160).regex(/^[a-z][a-z0-9-]*:[a-z][a-z0-9-]*:[a-z][a-z0-9-]*$(?![\s\S])/);
const condition = z.object({ field: FieldIdSchema, equals: BusinessScalarSchema }).strict();
export const BusinessFieldPermissionsSchema = z.object({ read: permission, write: permission, query: permission, export: permission }).strict();
export const BusinessFieldSchema = z.object({ id: FieldIdSchema, label: z.string().trim().min(1).max(80),
  type: z.enum(["text", "number", "date", "boolean", "enum"]), required: z.boolean().default(false),
  active: z.boolean().default(true), options: z.array(z.object({ value: z.string().min(1).max(80), label: z.string().min(1).max(80) }).strict()).max(50).optional(),
  maxLength: z.number().int().min(1).max(BUSINESS_LIMITS.cellCharacters).optional(), min: z.number().finite().optional(), max: z.number().finite().optional(),
  group: FieldIdSchema, when: condition.optional(), queryable: z.boolean().default(false), sortable: z.boolean().default(false),
  editable: z.boolean().default(true),
  defaultValue: BusinessScalarSchema.optional(),
  permissions: BusinessFieldPermissionsSchema
}).strict().superRefine((field, ctx) => {
  if (field.type === "enum" && !field.options?.length || field.type !== "enum" && field.options)
    ctx.addIssue({ code: "custom", message: "枚举字段须提供选项，其他类型不得提供选项" });
  if (field.options && new Set(field.options.map(option => option.value)).size !== field.options.length)
    ctx.addIssue({ code: "custom", message: "枚举值重复" });
  if (field.min !== undefined && field.max !== undefined && field.min > field.max)
    ctx.addIssue({ code: "custom", message: "最小值不能大于最大值" });
});
export type BusinessField = z.infer<typeof BusinessFieldSchema>;
export const BusinessActionSchema = z.object({ id: FieldIdSchema, label: z.string().min(1).max(80), permission,
  kind: z.enum(["create", "update", "command"]), bulk: z.boolean().default(false),
  limit: z.number().int().min(1).max(BUSINESS_LIMITS.bulk).default(1),
  confirmation: z.string().min(1).max(300), startsNewBusiness: z.boolean().default(false)
}).strict();
export const BusinessObjectSchema = z.object({ coreId: CoreIdSchema, id: FieldIdSchema, label: z.string().min(1).max(80),
  version: z.string().min(1).max(40), surfaces: z.array(z.enum(["admin", "customer-web", "staff-web", "wechat-customer", "wechat-staff"])).min(1).max(5),
  fields: z.array(BusinessFieldSchema).min(1).max(BUSINESS_LIMITS.fields - BUSINESS_LIMITS.extensions),
  groups: z.array(z.object({ id: FieldIdSchema, label: z.string().min(1).max(80) }).strict()).min(1).max(12),
  actions: z.array(BusinessActionSchema).min(1).max(16), defaultColumns: z.array(FieldIdSchema).min(1).max(BUSINESS_LIMITS.columns),
  permissions: z.object({ read: permission, configure: permission, extendRead: permission, extendWrite: permission,
    share: permission, transfer: permission, comment: permission, moderate: permission, attach: permission }).strict(),
  extensionProfiles: z.array(z.object({ id: FieldIdSchema, label: z.string().min(1).max(80), permissions: BusinessFieldPermissionsSchema }).strict()).max(8).default([]),
  extensions: z.boolean().default(false), comments: z.boolean().default(false), attachments: z.boolean().default(false)
}).strict().superRefine((object, ctx) => {
  const ids = new Set(object.fields.map(field => field.id)), groups = new Set(object.groups.map(group => group.id));
  if (ids.size !== object.fields.length || groups.size !== object.groups.length || new Set(object.actions.map(action => action.id)).size !== object.actions.length)
    ctx.addIssue({ code: "custom", message: "对象字段、分组和动作标识须唯一" });
  if (object.fields.some(field => field.id.startsWith("x_") || !groups.has(field.group)
    || field.when && (!ids.has(field.when.field) || field.when.field === field.id))
    || object.defaultColumns.some(id => !ids.has(id))) ctx.addIssue({ code: "custom", message: "字段引用不合法或占用扩展字段前缀" });
  // 条件只依赖无条件字段，避免循环及隐藏必填字段的歧义。
  if (object.fields.some(field => field.when && object.fields.find(dependency => dependency.id === field.when!.field)?.when))
    ctx.addIssue({ code: "custom", message: "条件依赖不能嵌套" });
  const prefix = `${object.coreId}:`;
  const permissions = [...Object.values(object.permissions), ...object.fields.flatMap(field => Object.values(field.permissions)),
    ...object.extensionProfiles.flatMap(profile => Object.values(profile.permissions)), ...object.actions.map(action => action.permission)];
  if (permissions.some(value => !value.startsWith(prefix))) ctx.addIssue({ code: "custom", message: "权限须属于声明 Core" });
  if (object.extensions && !object.extensionProfiles.length || new Set(object.extensionProfiles.map(profile => profile.id)).size !== object.extensionProfiles.length)
    ctx.addIssue({ code: "custom", message: "扩展字段须声明唯一的Core权限方案" });
});
export type BusinessObject = z.infer<typeof BusinessObjectSchema>;
export type BusinessDescriptor = Omit<BusinessObject, "permissions"> & {
  permissions: Record<keyof BusinessObject["permissions"], boolean>; definitionRevision: number; writableFields: string[];
  configuredFields?: BusinessField[];
};
export const FilterTermSchema = z.object({ field: FieldIdSchema,
  op: z.enum(["eq", "ne", "contains", "gt", "gte", "lt", "lte", "in", "empty"]),
  value: z.union([BusinessScalarSchema, z.array(BusinessScalarSchema).min(1).max(30)]).optional()
}).strict();
export type BusinessFilter = z.infer<typeof FilterTermSchema> | { and: BusinessFilter[] } | { or: BusinessFilter[] };
const tree: z.ZodType<BusinessFilter> = z.lazy(() => z.union([FilterTermSchema,
  z.object({ and: z.array(tree).min(1).max(BUSINESS_LIMITS.filters) }).strict(),
  z.object({ or: z.array(tree).min(1).max(BUSINESS_LIMITS.filters) }).strict()]));
// 在递归 schema 前限制深度，拒绝恶意深树；JSON 之外的循环引用同样拒绝。
export const BusinessFilterSchema = z.unknown().superRefine((input, ctx) => {
  let nodes = 0;
  const inspect = (value: unknown, depth: number): boolean => {
    if (++nodes > BUSINESS_LIMITS.filters || depth > BUSINESS_LIMITS.filterDepth || !value || typeof value !== "object") return false;
    const branch = (value as { and?: unknown; or?: unknown }).and ?? (value as { or?: unknown }).or;
    return branch === undefined || Array.isArray(branch) && branch.length > 0 && branch.every(child => inspect(child, depth + 1));
  };
  if (!inspect(input, 0)) ctx.addIssue({ code: "custom", message: "筛选复杂度超限" });
}).pipe(tree);
export const BusinessQuerySchema = z.object({ offset: z.number().int().min(0).max(100_000).default(0),
  limit: z.number().int().min(1).max(BUSINESS_LIMITS.page).default(20), filter: BusinessFilterSchema.optional(),
  sort: z.array(z.object({ field: FieldIdSchema, direction: z.enum(["asc", "desc"]) }).strict()).max(4).default([]),
  columns: z.array(FieldIdSchema).min(1).max(BUSINESS_LIMITS.columns).optional()
}).strict();
export type BusinessQuery = z.infer<typeof BusinessQuerySchema>;
export const BusinessRecordSchema = z.object({ id: BusinessIdSchema, revision: BusinessRevisionSchema,
  values: BusinessValuesSchema, extensionRevision: BusinessRevisionSchema.default(0), definitionRevision: BusinessRevisionSchema.default(0)
}).strict();
export type BusinessRecord = z.infer<typeof BusinessRecordSchema>;
export const BusinessViewSchema = z.object({ name: z.string().trim().min(1).max(80), visibility: z.enum(["personal", "shared"]),
  query: BusinessQuerySchema.omit({ offset: true, limit: true }) }).strict();
export type BusinessView = z.infer<typeof BusinessViewSchema>;
export const ExtensionDefinitionSchema = z.object({ fields: z.array(BusinessFieldSchema).max(BUSINESS_LIMITS.extensions) }).strict();
export const ActionInputSchema = z.object({ actionId: FieldIdSchema, operationId: BusinessIdSchema,
  objectId: BusinessIdSchema.optional(), expectedRevision: BusinessRevisionSchema.optional(),
  definitionRevision: BusinessRevisionSchema, extensionRevision: BusinessRevisionSchema.default(0),
  values: BusinessValuesSchema.default({}), expectedFacts: z.string().min(1).max(128).optional() }).strict();
export type BusinessActionInput = z.infer<typeof ActionInputSchema>;
export const RowOutcomeSchema = z.object({ row: z.number().int().positive(), operationId: BusinessIdSchema,
  status: z.enum(["pending", "submitting", "succeeded", "skipped", "refused", "failed", "unknown", "cancelled"]),
  objectId: BusinessIdSchema.optional(), code: z.string().max(80).optional(), message: z.string().max(300).optional() }).strict();
export type BusinessRowOutcome = z.infer<typeof RowOutcomeSchema>;
export const ImportMappingSchema = z.record(z.string().min(1).max(100), FieldIdSchema)
  .refine(value => Object.keys(value).length <= BUSINESS_LIMITS.columns && new Set(Object.values(value)).size === Object.keys(value).length, "映射目标须唯一");
export const ImportPreviewSchema = z.object({ operationId: BusinessIdSchema, actionId: FieldIdSchema,
  filename: z.string().min(1).max(160), format: z.enum(["csv", "xlsx"]),
  content: z.string().max(Math.ceil(BUSINESS_LIMITS.importBytes / 3) * 4), mapping: ImportMappingSchema,
  duplicates: z.literal("skip"), definitionRevision: BusinessRevisionSchema }).strict();
export const BulkPreviewSchema = z.object({ operationId: BusinessIdSchema, actionId: FieldIdSchema,
  targets: z.array(z.object({ id: BusinessIdSchema, revision: BusinessRevisionSchema }).strict()).min(1).max(BUSINESS_LIMITS.bulk),
  values: BusinessValuesSchema.default({}), definitionRevision: BusinessRevisionSchema }).strict();
export const BatchConfirmationSchema = z.object({ operationId: BusinessIdSchema, revision: BusinessRevisionSchema,
  digest: z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/) }).strict();
export const BusinessCommentSchema = z.object({ text: z.string().trim().min(1).max(4000),
  mentions: z.array(BusinessIdSchema).max(10).default([]) }).strict();
export class BusinessComponentsError extends Error {
  constructor(readonly code: "denied" | "unavailable" | "not_found" | "invalid" | "conflict" | "repair_required" | "expired", message: string) {
    super(message); this.name = "BusinessComponentsError";
  }
}
export function visibleBusinessField(field: BusinessField, values: BusinessValues): boolean {
  return field.active && (!field.when || values[field.when.field] === field.when.equals);
}
export function validateBusinessValue(field: BusinessField, value: BusinessScalar | undefined): string | undefined {
  if (value === undefined || value === null || value === "") return field.required ? "必填字段不能为空" : undefined;
  if (field.type === "text") return typeof value !== "string" || value.length > (field.maxLength ?? BUSINESS_LIMITS.cellCharacters) ? "文本长度或类型不符" : undefined;
  if (field.type === "boolean") return typeof value !== "boolean" ? "需要布尔值" : undefined;
  if (field.type === "number") return typeof value !== "number" || !Number.isFinite(value) || field.min !== undefined && value < field.min
    || field.max !== undefined && value > field.max ? "数值超出范围或类型不符" : undefined;
  if (field.type === "enum") return typeof value !== "string" || !field.options?.some(option => option.value === value) ? "枚举选项已不可用" : undefined;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value))
    || new Date(value).toISOString().slice(0, 10) !== value) return "需要有效的 YYYY-MM-DD 日期";
  return undefined;
}
export function validateBusinessValues(fields: readonly BusinessField[], values: BusinessValues,
  writable: ReadonlySet<string>, options: { partial?: boolean; /** 仅作when依据的当前受权事实，不是待写入值。 */ current?: BusinessValues } = {}): Record<string, string> {
  const errors: Record<string, string> = Object.create(null);
  const conditions = { ...options.current };
  // 先核本次写权，伪造的只读控制字段不能参与条件判断。
  for (const id of Object.keys(values)) {
    const field = fields.find(field => field.id === id);
    if (!field || !field.active || !writable.has(id)) errors[id] = "字段不可写";
    else conditions[id] = values[id];
  }
  for (const id of Object.keys(values)) {
    const field = fields.find(field => field.id === id);
    if (!errors[id] && field && !visibleBusinessField(field, conditions) && values[id] !== null && values[id] !== "") errors[id] = "字段当前不适用";
  }
  for (const field of fields) {
    if (!writable.has(field.id) || !visibleBusinessField(field, conditions) || options.partial && !Object.hasOwn(values, field.id)) continue;
    const error = validateBusinessValue(field, values[field.id]);
    if (error) errors[field.id] = error;
  }
  return errors;
}
export function validateBusinessQuery(query: BusinessQuery, fields: readonly BusinessField[], readable: ReadonlySet<string>): void {
  const requireField = (id: string, usage: "query" | "sort" | "column") => {
    const field = fields.find(value => value.id === id);
    if (!field?.active || !readable.has(id) || usage === "query" && !field.queryable || usage === "sort" && !field.sortable)
      throw new BusinessComponentsError("repair_required", "视图或查询包含当前不可用字段，请重新选择条件与列");
    return field;
  };
  const visit = (filter: BusinessFilter): void => {
    if ("and" in filter) return filter.and.forEach(visit);
    if ("or" in filter) return filter.or.forEach(visit);
    const field = requireField(filter.field, "query");
    if (filter.op === "empty") { if (filter.value !== undefined) throw new BusinessComponentsError("invalid", "空值条件不接受值"); return; }
    if (filter.op === "contains" && field.type !== "text" || ["gt", "gte", "lt", "lte"].includes(filter.op) && !["date", "number"].includes(field.type))
      throw new BusinessComponentsError("invalid", "筛选操作与字段类型不符");
    const values = filter.op === "in" ? filter.value : [filter.value];
    if (!Array.isArray(values) || values.some(value => Array.isArray(value) || value === undefined || validateBusinessValue({ ...field, required: false }, value)))
      throw new BusinessComponentsError("invalid", "筛选值与字段类型不符");
  };
  if (query.filter) visit(query.filter);
  query.sort.forEach(value => requireField(value.field, "sort"));
  query.columns?.forEach(id => requireField(id, "column"));
}
