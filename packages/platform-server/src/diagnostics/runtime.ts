/** 受信宿主的一次性诊断装配；只创建有界Recorder，不创建数据库或管理生命周期。
 * 一应用根调用一次并共享返回的runtime；业务/环境/详细维护HTTP仍由原宿主决定。 */
import { Module, type DynamicModule, type FactoryProvider, type ModuleMetadata } from "@nestjs/common";
import { APP_INTERCEPTOR } from "@nestjs/core";
import { PlatformDiagnosticRecorder } from "./recorder";
import { PLATFORM_DIAGNOSTIC_RECORDER, type PlatformHostDiagnostics } from "./http";
import { PlatformDiagnosticRequestInterceptor, PLATFORM_DIAGNOSTIC_HTTP_OPERATIONS } from "./request";

@Module({})
class PlatformDiagnosticRuntimeModule {}

export interface PlatformDiagnosticRuntimeOptions<Dependencies extends readonly unknown[] = []> {
  imports?: ModuleMetadata["imports"];
  operations: readonly string[];
  policy?: ConstructorParameters<typeof PlatformDiagnosticRecorder>[0]["policy"];
  correlationKey?: Uint8Array;
  /** 沿原请求订阅观察；默认不装拦截器、不开放维护HTTP。 */
  observeRequests?: boolean;
  /** 原数据库等既有提供者，启动时只接入一次；不从HTTP动态追加。 */
  attach?: { inject: NonNullable<FactoryProvider["inject"]>;
    useFactory(recorder: PlatformDiagnosticRecorder, ...dependencies: Dependencies): void };
}

export function createPlatformDiagnosticsRuntime<Dependencies extends readonly unknown[] = []>(
  options: PlatformDiagnosticRuntimeOptions<Dependencies>): PlatformHostDiagnostics {
  const operations = [...(options.observeRequests ? PLATFORM_DIAGNOSTIC_HTTP_OPERATIONS : []), ...options.operations];
  const policy = options.policy ? { ...options.policy } : undefined;
  const correlationKey = options.correlationKey ? Uint8Array.from(options.correlationKey) : undefined;
  const attach = options.attach?.useFactory;
  const runtime: DynamicModule = { module: PlatformDiagnosticRuntimeModule, imports: [...(options.imports ?? [])], providers: [
    { provide: PLATFORM_DIAGNOSTIC_RECORDER, inject: [...(options.attach?.inject ?? [])],
      useFactory: (...dependencies: Dependencies) => {
        const recorder = new PlatformDiagnosticRecorder({ operations, policy, correlationKey });
        attach?.(recorder, ...dependencies);
        return recorder;
      } },
    ...(options.observeRequests ? [{ provide: APP_INTERCEPTOR, inject: [PLATFORM_DIAGNOSTIC_RECORDER],
      useFactory: (recorder: PlatformDiagnosticRecorder) => new PlatformDiagnosticRequestInterceptor(recorder) }] : [])
  ], exports: [PLATFORM_DIAGNOSTIC_RECORDER] };
  return Object.freeze({ runtime, recorderToken: PLATFORM_DIAGNOSTIC_RECORDER });
}
