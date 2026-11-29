/** 采样已通过原Guard的处理器耗时。只按静态政策操作码定位，不记录 URL/参数/header/body。
 * 订阅仍沿原生命周期，退订记录 unknown，绝不据此取消或重发业务。 */
import type { CallHandler, ExecutionContext, NestInterceptor } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { Observable } from "rxjs";
import type { DiagnosticError, DiagnosticObservation } from "@rental-os/platform-contracts/diagnostics";
import { getRequestIdentity } from "../common/request-identity";
import { matchableRequestPath } from "../common/request-path";
import { PLATFORM_HTTP_OPERATIONS, platformHttpPolicy } from "../platform-http-policy";
import { classifyDiagnosticError, PlatformDiagnosticRecorder, type DiagnosticReference } from "./recorder";

export const PLATFORM_DIAGNOSTIC_HTTP_OPERATIONS = [...PLATFORM_HTTP_OPERATIONS.map(item => `http.${item.id}`),
  "http.selectedHost", "http.diagnostics"] as const;
export class PlatformDiagnosticRequestInterceptor implements NestInterceptor {
  constructor(private readonly recorder: PlatformDiagnosticRecorder) {}
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (!this.recorder.policy.enabled) return next.handle();
    const request = context.switchToHttp().getRequest<{ method: string; url: string; requestId?: string }>();
    const path = matchableRequestPath(request.url);
    const policy = platformHttpPolicy(request.method, path);
    const operation = path === "/platform/diagnostics" ? "http.diagnostics" : policy ? `http.${policy.id}` : "http.selectedHost";
    const reference: DiagnosticReference = { kind: "request", tenantId: getRequestIdentity()?.tenantId ?? "anonymous",
      id: request.requestId && /^[a-f0-9-]{36}$/iu.test(request.requestId) ? request.requestId : randomUUID() };
    return new Observable(subscriber => {
      const started = performance.now();
      let state: DiagnosticObservation["state"] = "unknown", error: DiagnosticError = "unknown";
      const subscription = this.recorder.runInContext(reference, () => next.handle().subscribe({
        next: value => subscriber.next(value),
        error: caught => { error = classifyDiagnosticError(caught); state = error === "denied" ? "rejected" : "unknown"; subscriber.error(caught); },
        complete: () => { state = "succeeded"; error = "none"; subscriber.complete(); }
      }));
      return () => {
        subscription.unsubscribe();
        const durationMs = Math.round((performance.now() - started) * 1000) / 1000;
        const slow = durationMs >= this.recorder.policy.slowRequestMs;
        if (slow || error !== "none" || Math.random() < this.recorder.policy.sampleRate) {
          try { this.recorder.observe(reference, { operation, observedAt: new Date().toISOString(), durationMs, state, error, slow,
            count: null, countCoverage: "not_observed", oldestAgeMs: null }); } catch { /* 不覆盖原HTTP结果。 */ }
        }
      };
    });
  }
}
