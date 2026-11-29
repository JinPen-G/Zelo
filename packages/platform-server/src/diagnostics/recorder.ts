/** 有界进程内诊断采样；不读配置文件、建后台计时器或发送网络请求。
 * 原执行/台账是状态权威，采样丢失、重启或过期不能证明操作未执行。 */
import { AsyncLocalStorage } from "node:async_hooks";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { assertDiagnosticObservation, assertDiagnosticPolicy, DIAGNOSTIC_KINDS,
  type DiagnosticCorrelationId, type DiagnosticError, type DiagnosticKind, type DiagnosticObservation,
  type DiagnosticPolicy } from "@rental-os/platform-contracts/diagnostics";

export const DEFAULT_DIAGNOSTIC_POLICY: Readonly<DiagnosticPolicy> = Object.freeze({ enabled: false, sampleRate: 0.1,
  maxEntries: 1000, retentionMs: 900000, slowRequestMs: 1000, slowQueryMs: 200, slowTransactionMs: 1000,
  queueLagMs: 60000, activation: "restart" });
export interface DiagnosticReference { kind: DiagnosticKind; tenantId: string; id: string }
interface Stored { observation: DiagnosticObservation; scope: DiagnosticCorrelationId; at: number }
interface Context { reference: DiagnosticReference; correlationId: DiagnosticCorrelationId }

/** 仅映射已知结构化错误码，不读取/保留 message、SQL、stack 或 response body。 */
export function classifyDiagnosticError(error: unknown): DiagnosticError {
  if (!error || typeof error !== "object") return "internal";
  let fields: Record<string, PropertyDescriptor>;
  try { fields = Object.getOwnPropertyDescriptors(error); } catch { return "internal"; }
  const code = fields.code?.value, status = fields.status?.value;
  if (status === 401 || status === 403) return "denied";
  if (status === 400 || status === 422) return "invalid_input";
  if (status === 409 || code === "P2002" || code === "P2034") return "conflict";
  if (status === 429 || code === "P2024") return "capacity";
  if (["ETIMEDOUT", "P1008", "P2028"].includes(code) || status === 408 || status === 504) return "timeout";
  if (["ECONNREFUSED", "ECONNRESET", "P1001", "P1002"].includes(code) || status === 503) return "dependency";
  return "internal";
}

export class PlatformDiagnosticRecorder {
  readonly policy: Readonly<DiagnosticPolicy>;
  readonly instanceId: DiagnosticCorrelationId;
  readonly startedAt = new Date().toISOString();
  private readonly secret: Buffer;
  private readonly context = new AsyncLocalStorage<Context>();
  private readonly operations: ReadonlySet<string>;
  private readonly entries: Array<Stored | undefined>;
  private cursor = 0;
  private dropped = 0;

  constructor(options: { operations: readonly string[]; policy?: Partial<Omit<DiagnosticPolicy, "activation">>;
    /** 同部署共享且独立保管的随机密钥；不提供时仅本进程关联，重启失联明确属正常采样边界。 */
    correlationKey?: Uint8Array }) {
    const policy = { ...DEFAULT_DIAGNOSTIC_POLICY, ...options.policy, activation: "restart" as const };
    assertDiagnosticPolicy(policy);
    if (!options.operations.length || options.operations.length > 4096 || options.operations.some(value =>
      !/^[a-zA-Z][a-zA-Z0-9_.:-]{0,79}$/u.test(value))) throw new Error("diagnostic_operation_catalog_invalid");
    if (options.correlationKey && options.correlationKey.length !== 32) throw new Error("diagnostic_correlation_key_invalid");
    this.secret = Buffer.from(options.correlationKey ?? randomBytes(32));
    this.policy = Object.freeze(policy);
    this.operations = new Set(options.operations);
    this.entries = new Array(policy.maxEntries);
    this.instanceId = this.correlate({ kind: "request", tenantId: "process", id: randomUUID() });
  }

  /** 原对象 ID 必须由受控服务端给出；相同租户/类别/ID使用同一脱敏关联，跨租户隔离。 */
  correlate(reference: DiagnosticReference): DiagnosticCorrelationId {
    if (!DIAGNOSTIC_KINDS.includes(reference.kind) || !reference.tenantId || !reference.id
      || reference.tenantId.length > 191 || reference.id.length > 512) throw new Error("diagnostic_reference_invalid");
    return `d1_${createHmac("sha256", this.secret).update(JSON.stringify(["zelo.diagnostic.1", reference.kind,
      reference.tenantId, reference.id])).digest("hex")}`;
  }

  /** 只包装一次原调用，不重试/取消/重发；耗时包含该调用内等待，不冒称纯数据库执行时间。 */
  runInContext<T>(reference: DiagnosticReference, work: () => T): T {
    return this.context.run({ reference, correlationId: this.correlate(reference) }, work);
  }

  /** 原事务回调分段：acquire包含池等待和BEGIN，不猜测纯等待；只执行一次原transaction。 */
  transaction<Tx, T>(reference: DiagnosticReference, operation: string, acquisitionOperation: string,
    transaction: (consume: (tx: Tx) => Promise<T>) => Promise<T>, work: (tx: Tx) => Promise<T>): Promise<T> {
    if (!this.policy.enabled) return transaction(work);
    const started = performance.now();
    return this.measure({ ...reference, kind: "transaction" }, operation, () => transaction(async tx => {
      const durationMs = Math.round((performance.now() - started) * 1000) / 1000;
      try { this.observe({ ...reference, kind: "connection_wait" }, { operation: acquisitionOperation,
        observedAt: new Date().toISOString(), durationMs, state: "succeeded", error: "none",
        slow: durationMs >= this.policy.slowQueryMs, count: null, countCoverage: "not_observed", oldestAgeMs: null });
      } catch { this.dropped++; }
      return work(tx);
    }));
  }

  /** 同一异步调用的耗时与结果观察；不会建立第二次执行。 */
  measure<T>(reference: DiagnosticReference, operation: string, execute: () => Promise<T>): Promise<T> {
    if (!this.policy.enabled) return execute();
    if (!this.operations.has(operation)) { this.dropped++; return execute(); }
    const parentId = this.context.getStore()?.correlationId ?? null;
    const work = () => this.time(reference.kind, () => reference, operation, parentId, execute);
    if (reference.kind === "query" || reference.kind === "connection_wait") return work();
    let correlationId: DiagnosticCorrelationId;
    try { correlationId = this.correlate(reference); } catch { this.dropped++; return execute(); }
    return this.context.run({ reference, correlationId }, work);
  }

  /** 查询是叶观察；只有实际入样时读取原请求作用域并生成关联引用，原next仍只调用一次。 */
  measureQuery<T>(operation: string, reference: () => Omit<DiagnosticReference, "kind">, execute: () => Promise<T>): Promise<T> {
    if (!this.policy.enabled) return execute();
    if (!this.operations.has(operation)) { this.dropped++; return execute(); }
    return this.time("query", () => ({ ...reference(), kind: "query" }), operation,
      this.context.getStore()?.correlationId ?? null, execute);
  }

  private async time<T>(kind: DiagnosticKind, reference: () => DiagnosticReference, operation: string,
    parentId: DiagnosticCorrelationId | null, execute: () => Promise<T>): Promise<T> {
    const start = performance.now();
    let error: DiagnosticError = "none";
    try { return await execute(); }
    catch (caught) { error = classifyDiagnosticError(caught); throw caught; }
    finally {
      const durationMs = Math.round((performance.now() - start) * 1000) / 1000;
      const threshold = kind === "query" || kind === "connection_wait" ? this.policy.slowQueryMs
        : kind === "transaction" ? this.policy.slowTransactionMs : this.policy.slowRequestMs;
      const slow = durationMs >= threshold;
      if (slow || error !== "none" || Math.random() < this.policy.sampleRate) {
        // 采样失败不能覆盖原结果/错误，不能让调用者把诊断故障误认为原操作失败而重发。
        try {
          const selected = reference();
          this.append(selected, {
            correlationId: this.correlate(selected), parentId, kind, operation, observedAt: new Date().toISOString(), durationMs,
            state: error === "none" ? "succeeded" : error === "denied" ? "rejected"
              : ["timeout", "dependency", "internal"].includes(error) ? "unknown" : "failed", error, slow,
            count: null, countCoverage: "not_observed", oldestAgeMs: null
          });
        } catch { this.dropped++; }
      }
    }
  }

  /** 原 job/event/AI 台账的只读投影；状态必须由原所有者提供，诊断本身不判断重试安全。 */
  observe(reference: DiagnosticReference, value: Omit<DiagnosticObservation, "correlationId" | "kind" | "parentId" >) {
    if (!this.policy.enabled) return;
    this.assertOperation(value.operation);
    this.append(reference, { ...value, correlationId: this.correlate(reference), kind: reference.kind,
      parentId: this.context.getStore()?.correlationId ?? null });
  }

  /** 此读取器仅交当前权威回调调用。对象模式只能查原 ACL 刚核准的有限引用，不接受前端脱敏 ID 授权。 */
  read(selection: { mode: "maintainer" } | { mode: "authorized_object"; references: readonly DiagnosticReference[] }, limit = 100) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) throw new Error("diagnostic_limit_invalid");
    if (selection.mode === "authorized_object" && (selection.references.length < 1 || selection.references.length > 200))
      throw new Error("diagnostic_reference_limit");
    const allowed = selection.mode === "authorized_object" ? new Set(selection.references.map(item => this.correlate(item))) : null;
    const now = Date.now(), cutoff = now - this.policy.retentionMs;
    const values: Stored[] = [];
    for (let i = 0; i < this.entries.length; i++) {
      const entry = this.entries[i];
      if (!entry) continue;
      if (entry.at < cutoff) { this.entries[i] = undefined; continue; }
      if (!allowed || allowed.has(entry.scope)) values.push(entry);
    }
    values.sort((a, b) => b.at - a.at);
    return { policy: { ...this.policy }, coverage: { kind: "process_local_bounded_sample" as const,
      startedAt: this.startedAt, retainedFrom: new Date(Math.max(Date.parse(this.startedAt), cutoff)).toISOString(),
      dropped: allowed ? null : this.dropped, truncated: values.length > limit },
    // 对象投影不泄露其他对象或跨租户父关联；需要多个授权对象时仍逐个核 ACL。
    observations: values.slice(0, limit).map(({ observation }) => ({ ...observation,
      parentId: allowed && !allowed.has(observation.parentId!) ? null : observation.parentId })) };
  }

  private assertOperation(operation: string) {
    if (!this.operations.has(operation)) throw new Error("diagnostic_operation_not_registered");
  }
  private append(reference: DiagnosticReference, observation: DiagnosticObservation) {
    assertDiagnosticObservation(observation);
    const now = Date.now(), at = Date.parse(observation.observedAt);
    if (!Number.isFinite(at) || at > now + 1000 || at < now - this.policy.retentionMs) throw new Error("diagnostic_observation_time_invalid");
    if (this.entries[this.cursor] && this.entries[this.cursor]!.at >= now - this.policy.retentionMs) this.dropped++;
    this.entries[this.cursor] = { observation: { ...observation }, scope: observation.correlationId, at };
    this.cursor = (this.cursor + 1) % this.entries.length;
  }
}
