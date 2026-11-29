/** 浏览器和编程 Agent 共用的 AI 接入资料与纯输入校验。消费工具自己的原 schema，
 * 不提供身份、运行器、批准或调用回调；通过校验不代表工具可用或有权执行。
 */
import { z, type ZodTypeAny, type ZodIssue } from "zod";
import { CorePackagePathSchema } from "./manifest";
import { coreOpenApiSchema } from "./schema";

export const AI_DEVELOPMENT_LAYERS = Object.freeze({
  validate: { readsFacts: false, persists: false, executesBusiness: false, callsModel: false },
  facts: { readsFacts: true, persists: false, executesBusiness: false, callsModel: false },
  prepare: { readsFacts: true, persists: true, executesBusiness: false, callsModel: false },
  approve: { readsFacts: true, persists: true, executesBusiness: false, callsModel: false },
  execute: { readsFacts: true, persists: true, executesBusiness: true, callsModel: "registered_tool_only" },
  observe: { readsFacts: true, persists: false, executesBusiness: false, callsModel: false }
} as const);
export type AiDevelopmentLayer = keyof typeof AI_DEVELOPMENT_LAYERS;
const source = z.object({ module: z.string().min(1).max(214), file: CorePackagePathSchema,
  symbol: z.string().regex(/^[A-Za-z_$][A-Za-z0-9_$]{0,127}$/u) }).strict();
export const AiDevelopmentIssueSchema = source.extend({
  field: z.string().max(512), code: z.enum(["required", "type", "unknown_field", "range", "format", "choice", "constraint"]),
  reason: z.string().min(1).max(160), repair: z.string().min(1).max(240)
});
export const AiDevelopmentValidationSchema = z.object({ layer: z.literal("validate"), valid: z.boolean(),
  issues: z.array(AiDevelopmentIssueSchema).max(20), truncated: z.boolean(), executionGranted: z.literal(false),
  effects: z.object({ readsFacts: z.literal(false), persists: z.literal(false), executesBusiness: z.literal(false), callsModel: z.literal(false) }).strict()
}).strict();
export type AiDevelopmentValidation = z.infer<typeof AiDevelopmentValidationSchema>;

function diagnosis(issue: ZodIssue) {
  switch (issue.code) {
    case "invalid_type": return issue.received === "undefined"
      ? { code: "required" as const, reason: "缺少必填字段", repair: "补齐原请求 schema 中的必填字段" }
      : { code: "type" as const, reason: "字段类型不符合原请求合同", repair: "按正式输入类型提供值，不转换身份或权限字段" };
    case "unrecognized_keys": return { code: "unknown_field" as const, reason: "包含未声明的字段", repair: "只发送原 schema 声明的字段；不传身份、权限或批准证明" };
    case "too_small": case "too_big": return { code: "range" as const, reason: "字段长度、数量或数值超出合同范围", repair: "核对该字段的最小值、最大值和长度约束" };
    case "invalid_string": return { code: "format" as const, reason: "字段格式不符合合同", repair: "按原 schema 提供正确格式；不要自行生成原对象或批准引用" };
    case "invalid_enum_value": case "invalid_literal": case "invalid_union_discriminator": return { code: "choice" as const, reason: "字段不是已登记的选择值", repair: "从该固定版本 schema 的枚举或字面值中选择" };
    default: return { code: "constraint" as const, reason: "字段或关联条件未通过原校验", repair: "核对原 schema 的联合、版本及跨字段约束，不省略原校验" };
  }
}

/** 不返回输入值或任意 refinement 文案，未知字段名也不进入错误响应。 */
function safeFieldPath(schema: ZodTypeAny, path: ZodIssue['path']): string {
  let current: ZodTypeAny | undefined = schema;
  return path.slice(0, 20).map(part => {
    while (current instanceof z.ZodOptional || current instanceof z.ZodNullable || current instanceof z.ZodDefault || current instanceof z.ZodEffects)
      current = current instanceof z.ZodEffects ? current.innerType() : current instanceof z.ZodDefault ? current._def.innerType : current.unwrap();
    if (typeof part === 'number' && Number.isSafeInteger(part) && part >= 0 && current instanceof z.ZodArray) {
      current = current.element; return `[${part}]`;
    }
    if (typeof part === 'string' && current instanceof z.ZodObject && Object.hasOwn(current.shape, part)) {
      current = current.shape[part]; return part;
    }
    current = undefined; return '[field]';
  }).join('.').slice(0, 512);
}
export function validateAiDevelopmentInput(input: { source: z.infer<typeof source>; schema: ZodTypeAny; value: unknown }): AiDevelopmentValidation {
  const location = source.parse(input.source), parsed = input.schema.safeParse(input.value);
  const issues = parsed.success ? [] : parsed.error.issues;
  return AiDevelopmentValidationSchema.parse({ layer: "validate", valid: parsed.success,
    issues: issues.slice(0, 20).map(issue => ({ ...location,
      field: safeFieldPath(input.schema, issue.path),
      ...diagnosis(issue) })), truncated: issues.length > 20, executionGranted: false, effects: AI_DEVELOPMENT_LAYERS.validate });
}

const toolIdentity = z.object({ code: z.string().regex(/^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/u).max(191),
  version: z.string().min(1).max(64), permissions: z.array(z.string().regex(/^[a-z][a-z0-9.-]*:[a-z][a-z0-9.-]*:[a-z][a-z0-9.-]*$/u)).min(1).max(50),
  effect: z.enum(["read", "idempotent", "non_idempotent", "model"]) }).strict();
export type AiToolDevelopmentDefinition = z.infer<typeof toolIdentity> & { input: ZodTypeAny; output: ZodTypeAny };
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).filter(([, child]) => child !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, child]) => `${JSON.stringify(key)}:${stable(child)}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}
/** 从原输入/输出 schema 预览工具改动。不声称两个 JSON schema 的任意变化可安全兼容。
 * 相同 code/version 的合同变化明确拒绝；新版本仍需显式发布和宿主验证。
 */
export function reviewAiToolDevelopmentChange(before: AiToolDevelopmentDefinition, after: AiToolDevelopmentDefinition) {
  const describe = (value: AiToolDevelopmentDefinition) => ({ ...toolIdentity.parse({ code: value.code, version: value.version,
    permissions: value.permissions, effect: value.effect }), input: coreOpenApiSchema(value.input), output: coreOpenApiSchema(value.output) });
  const previous = describe(before), next = describe(after);
  const fields = (["code", "version", "permissions", "effect", "input", "output"] as const).filter(key => stable(previous[key]) !== stable(next[key]));
  const collision = previous.code === next.code && previous.version === next.version && fields.length > 0;
  return { format: "zelo-ai-tool-change-review-1" as const, previous, next, fields,
    state: collision ? "version_conflict" as const : fields.length ? "review_required" as const : "unchanged" as const,
    repair: collision ? "为合同变化声明新工具版本，保留旧计划/批准/收据的精确读取与执行绑定，不覆盖已发布版本"
      : "核对输入、输出、权限及副作用；新任务仅使用明确发布版本，已有任务继续原绑定",
    checks: { input: "original_schema", output: "original_schema", permissions: "current_authority", budget: "original_task_ledger",
      historicalContext: "retain_original_binding", unknown: "read_original_result_no_redispatch" } as const,
    effects: { publishes: false, modelCalls: false, executionGranted: false } as const };
}
