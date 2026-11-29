/** 脱敏只读诊断协议。关联标识只供定位，不能用于授权、恢复执行或证明原操作未提交。
 * 不承载 SQL/参数、请求正文、模型内容、凭据、原业务标识或任意错误文本。 */
export const PLATFORM_DIAGNOSTICS_FORMAT = "zelo-platform-diagnostics-1" as const;
export const PLATFORM_DIAGNOSTICS_PATH = "/platform/diagnostics" as const;
export const PLATFORM_DIAGNOSTICS_PERMISSION = "system:params:manage" as const;
export const DIAGNOSTIC_KINDS = ["request", "query", "transaction", "connection_wait", "job", "event", "ai_task"] as const;
export const DIAGNOSTIC_LAYERS = ["liveness", "readiness", "dependencies", "installation", "authorization", "business"] as const;
export const DIAGNOSTIC_STATES = ["available", "degraded", "unavailable", "unknown", "not_checked", "not_applicable"] as const;
export const DIAGNOSTIC_REASONS = ["observed", "not_configured", "not_observed", "source_unavailable", "stale",
  "draining", "disabled", "access_denied", "selection_unverified", "migration_pending", "migration_incomplete",
  "initialization_required", "original_result_required", "host_observation_required", "dependency_failed"] as const;
export const DIAGNOSTIC_ERRORS = ["none", "denied", "invalid_input", "conflict", "timeout", "capacity", "dependency",
  "cancelled", "unknown", "internal"] as const;
export type DiagnosticKind = typeof DIAGNOSTIC_KINDS[number];
export type DiagnosticLayerName = typeof DIAGNOSTIC_LAYERS[number];
export type DiagnosticState = typeof DIAGNOSTIC_STATES[number];
export type DiagnosticReason = typeof DIAGNOSTIC_REASONS[number];
export type DiagnosticError = typeof DIAGNOSTIC_ERRORS[number];
export type DiagnosticCorrelationId = `d1_${string}`;

export interface DiagnosticLayer {
  layer: DiagnosticLayerName;
  state: DiagnosticState;
  reason: DiagnosticReason;
  evidence: "process" | "original_installation" | "database_connection" | "current_principal" | "host" | "none";
  /** 没有读到该层的原事实时必须为 null，不能借报告生成时间补造。 */
  observedAt: string | null;
}
export interface DiagnosticObservation {
  correlationId: DiagnosticCorrelationId;
  parentId: DiagnosticCorrelationId | null;
  kind: DiagnosticKind;
  /** 受控宿主静态登记的操作码，不得来自路径值、参数、错误消息或模型。 */
  operation: string;
  observedAt: string;
  durationMs: number | null;
  state: "succeeded" | "failed" | "rejected" | "pending" | "unknown";
  error: DiagnosticError;
  slow: boolean;
  /** 原台账观察的数量/最老等待时间；未读不得填零。 */
  count: number | null;
  countCoverage: "exact" | "lower_bound" | "not_observed";
  oldestAgeMs: number | null;
}
export interface DiagnosticPolicy {
  enabled: boolean;
  sampleRate: number;
  maxEntries: number;
  retentionMs: number;
  slowRequestMs: number;
  slowQueryMs: number;
  slowTransactionMs: number;
  queueLagMs: number;
  /** 静态宿主启动时生效；不从诊断 HTTP 改配置。 */
  activation: "restart";
}
export interface DiagnosticProjection {
  audience: "maintainer" | "authorized_object";
  currentAuthority: "revalidated";
  historicalAccess: false;
  executionGranted: false;
}
export interface DiagnosticRuntimeSettings {
  activation: "restart";
  /** 只投影启动时显式交给原Client的数值；未显式提供时不猜测引擎/CPU默认值。 */
  database: {
    connectionLimit: number | null;
    poolTimeoutSeconds: number | null;
    connectTimeoutSeconds: number | null;
    source: "startup_configuration" | "unavailable";
    unspecified: "driver_default_not_observed";
  };
  diagnosticTransaction: { maxWaitMs: number; timeoutMs: number; isolationLevel: "RepeatableRead" };
  worker: { state: "manual_only" | "host_observation_required"; concurrency: number | null;
    dueBatchLimit: number | null; automaticDispatch: false | null };
}
export interface PlatformDiagnosticSnapshot {
  format: typeof PLATFORM_DIAGNOSTICS_FORMAT;
  observedAt: string;
  instanceId: DiagnosticCorrelationId;
  projection: DiagnosticProjection;
  source: { version: string | null; commit: string | null; selectionSha256: string | null };
  layers: DiagnosticLayer[];
  policy: DiagnosticPolicy;
  /** 老宿主缺此字段时仍是未观察，不能以本机配置填充远端有效配置。 */
  runtimeSettings?: DiagnosticRuntimeSettings;
  coverage: { kind: "process_local_bounded_sample"; startedAt: string; retainedFrom: string;
    dropped: number | null; /** 本批返回上限内的样本，不是全量请求/任务账。 */ truncated: boolean };
  observations: DiagnosticObservation[];
}
export interface DiagnosticObjectSnapshot {
  format: typeof PLATFORM_DIAGNOSTICS_FORMAT;
  observedAt: string;
  projection: DiagnosticProjection & { audience: "authorized_object" };
  observations: DiagnosticObservation[];
  truncated: boolean;
}

/** 同源 JSON Schema 只用于此窄协议；不依赖 AI/Core schema 或第三方运行时。 */
interface Schema {
  type?: "object" | "array" | "string" | "number" | "integer" | "boolean" | "null";
  properties?: Record<string, Schema>; required?: string[]; additionalProperties?: false;
  items?: Schema; minItems?: number; maxItems?: number; enum?: readonly unknown[];
  minimum?: number; maximum?: number; minLength?: number; maxLength?: number; pattern?: string;
  oneOf?: Schema[];
}
const object = (properties: Record<string, Schema>, optional: readonly string[] = []): Schema => ({ type: "object", properties,
  required: Object.keys(properties).filter(key => !optional.includes(key)), additionalProperties: false });
const text = (pattern: string, maxLength: number): Schema => ({ type: "string", minLength: 1, maxLength, pattern });
const choices = (...values: readonly string[]): Schema => ({ type: "string", enum: values });
const number = (minimum: number, maximum: number, integer = false): Schema => ({ type: integer ? "integer" : "number", minimum, maximum });
const nullable = (value: Schema): Schema => ({ oneOf: [value, { type: "null" }] });
const flag: Schema = { type: "boolean" }, no: Schema = { type: "boolean", enum: [false] };
const time = text("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$", 24);
const correlation = text("^d1_[a-f0-9]{64}$", 67), duration = nullable(number(0, Number.MAX_SAFE_INTEGER));
const layer = object({ layer: choices(...DIAGNOSTIC_LAYERS), state: choices(...DIAGNOSTIC_STATES),
  reason: choices(...DIAGNOSTIC_REASONS), evidence: choices("process", "original_installation", "database_connection", "current_principal", "host", "none"), observedAt: nullable(time) });
const observation = object({ correlationId: correlation, parentId: nullable(correlation), kind: choices(...DIAGNOSTIC_KINDS),
  operation: text("^[a-zA-Z][a-zA-Z0-9_.:-]{0,79}$", 80), observedAt: time, durationMs: duration,
  state: choices("succeeded", "failed", "rejected", "pending", "unknown"), error: choices(...DIAGNOSTIC_ERRORS), slow: flag,
  count: nullable(number(0, Number.MAX_SAFE_INTEGER, true)), countCoverage: choices("exact", "lower_bound", "not_observed"), oldestAgeMs: duration });
const policy = object({ enabled: flag, sampleRate: number(0, 1), maxEntries: number(16, 10000, true),
  retentionMs: number(1000, 86400000, true), slowRequestMs: number(1, 60000, true),
  slowQueryMs: number(1, 60000, true), slowTransactionMs: number(1, 60000, true), queueLagMs: number(1, 86400000, true),
  activation: choices("restart") });
const projection = object({ audience: choices("maintainer", "authorized_object"), currentAuthority: choices("revalidated"),
  historicalAccess: no, executionGranted: no });
const runtimeSettings = object({ activation: choices("restart"), database: object({
  connectionLimit: nullable(number(1, 2147483647, true)), poolTimeoutSeconds: nullable(number(0, 2147483647, true)),
  connectTimeoutSeconds: nullable(number(0, 2147483647, true)), source: choices("startup_configuration", "unavailable"),
  unspecified: choices("driver_default_not_observed") }),
  diagnosticTransaction: object({ maxWaitMs: number(1, 60000, true), timeoutMs: number(1, 60000, true), isolationLevel: choices("RepeatableRead") }),
  worker: object({ state: choices("manual_only", "host_observation_required"), concurrency: nullable(number(1, 10000, true)),
    dueBatchLimit: nullable(number(1, 10000, true)), automaticDispatch: nullable(no) }) });
export const PLATFORM_DIAGNOSTIC_SCHEMAS = {
  DiagnosticLayer: layer, DiagnosticObservation: observation, DiagnosticPolicy: policy, DiagnosticProjection: projection,
  DiagnosticRuntimeSettings: runtimeSettings,
  PlatformDiagnosticSnapshot: object({ format: choices(PLATFORM_DIAGNOSTICS_FORMAT), observedAt: time, instanceId: correlation,
    projection, source: object({ version: nullable(text("^[0-9]+\\.[0-9]+\\.[0-9]+(?:-[0-9A-Za-z.-]+)?$", 64)),
      commit: nullable(text("^[a-f0-9]{40}$", 40)), selectionSha256: nullable(text("^[a-f0-9]{64}$", 64)) }),
    layers: { type: "array", items: layer, minItems: 6, maxItems: 6 }, policy, runtimeSettings,
    coverage: object({ kind: choices("process_local_bounded_sample"), startedAt: time, retainedFrom: time,
      dropped: nullable(number(0, Number.MAX_SAFE_INTEGER, true)), truncated: flag }),
    observations: { type: "array", items: observation, maxItems: 200 } }, ["runtimeSettings"]),
  DiagnosticObjectSnapshot: object({ format: choices(PLATFORM_DIAGNOSTICS_FORMAT), observedAt: time,
    projection: object({ audience: choices("authorized_object"), currentAuthority: choices("revalidated"),
      historicalAccess: no, executionGranted: no }),
    observations: { type: "array", items: observation, maxItems: 200 }, truncated: flag })
} as const;

function valid(schema: Schema, value: unknown): boolean {
  if (schema.oneOf) return schema.oneOf.filter(choice => valid(choice, value)).length === 1;
  if (schema.enum && !schema.enum.includes(value)) return false;
  if (schema.type === "null") return value === null;
  if (schema.type === "boolean") return typeof value === "boolean";
  if (schema.type === "number" || schema.type === "integer") return typeof value === "number" && Number.isFinite(value)
    && (schema.type !== "integer" || Number.isSafeInteger(value)) && value >= schema.minimum! && value <= schema.maximum!;
  if (schema.type === "string") return typeof value === "string" && value.length >= (schema.minLength ?? 0)
    && value.length <= (schema.maxLength ?? Infinity) && (!schema.pattern || new RegExp(schema.pattern, "u").test(value))
    && (schema !== time || !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value);
  if (schema.type === "array") return Array.isArray(value) && value.length >= (schema.minItems ?? 0)
    && value.length <= (schema.maxItems ?? Infinity) && value.every(item => valid(schema.items!, item));
  if (!value || typeof value !== "object" || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return false;
  const fields = Object.getOwnPropertyDescriptors(value), keys = Reflect.ownKeys(fields);
  return schema.required!.every(key => Object.hasOwn(fields, key)) && keys.every(key => {
    if (typeof key !== "string" || !Object.hasOwn(schema.properties!, key)) return false;
    const field = fields[key];
    return field.enumerable && Object.hasOwn(field, "value") && valid(schema.properties![key], field.value);
  });
}
export function assertDiagnosticObservation(value: unknown): asserts value is DiagnosticObservation {
  if (!valid(observation, value)) throw new Error("diagnostic_observation_invalid");
  const observed = value as DiagnosticObservation;
  if ((observed.count === null) !== (observed.countCoverage === "not_observed")) throw new Error("diagnostic_count_evidence_invalid");
}
export function assertDiagnosticPolicy(value: unknown): asserts value is DiagnosticPolicy {
  if (!valid(policy, value)) throw new Error("diagnostic_policy_invalid");
}
export function assertDiagnosticLayer(value: unknown): asserts value is DiagnosticLayer {
  if (!valid(layer, value)) throw new Error("diagnostic_layer_invalid");
  const observed = value as DiagnosticLayer;
  if (["not_checked", "unknown"].includes(observed.state) && observed.reason === "observed"
    || ["available", "degraded", "unavailable"].includes(observed.state) && observed.observedAt === null)
    throw new Error("diagnostic_layer_evidence_invalid");
}
export function assertPlatformDiagnosticSnapshot(value: unknown): asserts value is PlatformDiagnosticSnapshot {
  if (!valid(PLATFORM_DIAGNOSTIC_SCHEMAS.PlatformDiagnosticSnapshot, value)) throw new Error("diagnostic_snapshot_invalid");
  const snapshot = value as PlatformDiagnosticSnapshot;
  if (new Set(snapshot.layers.map(item => item.layer)).size !== DIAGNOSTIC_LAYERS.length) throw new Error("diagnostic_layers_incomplete");
  snapshot.layers.forEach(assertDiagnosticLayer);
  snapshot.observations.forEach(assertDiagnosticObservation);
}
