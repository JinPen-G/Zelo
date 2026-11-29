/** 默认无Core的受控宿主装配，仅包含公共源码、公共数据库与公开设置。 */
import { Module, type DynamicModule, type ExecutionContext } from "@nestjs/common";
import { APP_INTERCEPTOR } from "@nestjs/core";
import { PlatformAuthGuard, PlatformServerModule, createPlatformOpenApi, type RegisteredCoreHttpAccess } from "@rental-os/platform-server";
import { createPlatformCoreHttpAccess, createPlatformCoreOpenApi, createPlatformCorePackageAssemblyHttpAccess,
  createPlatformCorePackageOpenApi, type CoreHostHttpApplication, type CorePackageAssembly } from "@rental-os/platform-core-host";
import { PlatformDatabaseClient, PlatformDatabaseModule } from "./database";
import { CORE_HOST_APPLICATION, CORE_PACKAGE_ASSEMBLY, publicCoreModule, publicCorePackagesModule, publicIntegrationBusiness } from "./core-assembly";
import { PlatformApplicationLifecycle } from "./lifecycle";
import { createPlatformDiagnosticsOpenApi, withPlatformDiagnosticsHttpAccess,
  type PlatformHostDiagnostics } from "@rental-os/platform-server/diagnostics";
import { publicDiagnostics } from "./diagnostics";
import { createPlatformAutomation, PlatformAutomationModule, createPlatformAutomationOpenApi, withPlatformAutomationHttpAccess,
  AUTOMATION_DIAGNOSTIC_OPERATIONS, PLATFORM_AUTOMATION, type PlatformHostAutomation, type AutomationCoreParticipants } from "@rental-os/platform-server/automation";
import { PlatformIdentityRepository } from "@rental-os/platform-server/identity";
import { PlatformPrincipalAuthority } from "@rental-os/platform-server/principal";
import type { PlatformDiagnosticRecorder } from "@rental-os/platform-server/diagnostics";
import type { PublicDatabaseTransaction } from "./database";
import { createPlatformCollaboration, createCollaborationRetention, PlatformCollaborationModule, createPlatformCollaborationOpenApi,
  withPlatformCollaborationHttpAccess, type CollaborationCoreParticipants } from "@rental-os/platform-server/collaboration";
import type { PlatformAutomationRuntime } from "@rental-os/platform-server/automation";
import { PLATFORM_COMMERCE, type PlatformCommerceRuntime } from "@rental-os/platform-server/commerce";

@Module({ imports: [PlatformDatabaseModule], providers: [{
  provide: PlatformApplicationLifecycle, inject: [PlatformDatabaseClient],
  useFactory: (database: PlatformDatabaseClient) => new PlatformApplicationLifecycle(database)
}], exports: [PlatformApplicationLifecycle] })
class PlatformLifecycleModule {}

const createOpenApi = () => createPlatformCollaborationOpenApi(createPlatformAutomationOpenApi(createPlatformDiagnosticsOpenApi(createPlatformCorePackageOpenApi(createPlatformCoreOpenApi(createPlatformOpenApi({ commerce: true }))))));

/** Optional modules extend the same public service instance, Guard, lifecycle and database. */
export interface PlatformHostContribution {
  /** 受控宿主静态贡献；不来自请求/模型，不在运行时注册或替换Recorder。 */
  diagnosticOperations?: readonly string[];
  /** 受信静态Core参加者；默认仅定时站内通知、worker关闭，不从HTTP或env登记执行代码。 */
  automation?: {
    imports?: DynamicModule["imports"];
    inject?: import("@nestjs/common").FactoryProvider["inject"];
    useFactory: (...dependencies: any[]) => AutomationCoreParticipants<PublicDatabaseTransaction>;
    worker?: { enabled: boolean; intervalMs: number; onError(code: "automation_worker_unavailable"): void };
  };
  collaboration?: {
    imports?: DynamicModule["imports"];
    inject?: import("@nestjs/common").FactoryProvider["inject"];
    useFactory: (...dependencies: any[]) => CollaborationCoreParticipants<PublicDatabaseTransaction>;
  };
  extendHttp(access: RegisteredCoreHttpAccess): RegisteredCoreHttpAccess;
  extendOpenApi(document: ReturnType<typeof createOpenApi>): ReturnType<typeof createOpenApi>;
  modules(platform: DynamicModule, diagnostics: PlatformHostDiagnostics, automation: PlatformHostAutomation): readonly DynamicModule[];
}

function platformServer(contribution?: PlatformHostContribution) {
  const document = createOpenApi();
  return PlatformServerModule.register({ imports: [PlatformDatabaseModule, publicCoreModule, publicCorePackagesModule, PlatformLifecycleModule],
    inject: [PlatformDatabaseClient], useFactory: (database: PlatformDatabaseClient) => database,
    commerce: { allowSelfService: process.env.PLATFORM_COMMERCE_SELF_SERVICE === "true", allowLocalHttp: process.env.NODE_ENV !== "production", events: true },
    integrationBusiness: publicIntegrationBusiness,
    guardProvider: { provide: "public.request-guard", inject: [PlatformAuthGuard, PlatformApplicationLifecycle],
      useFactory: (guard: PlatformAuthGuard, lifecycle: PlatformApplicationLifecycle) => ({
        canActivate: (context: ExecutionContext) => lifecycle.runRequest(() => guard.canActivate(context))
      }) },
    coreHttpProvider: { provide: "public.core-http", inject: [CORE_HOST_APPLICATION, CORE_PACKAGE_ASSEMBLY],
      useFactory: (application: CoreHostHttpApplication, packages: CorePackageAssembly) => {
        const access = withPlatformCollaborationHttpAccess(withPlatformAutomationHttpAccess(withPlatformDiagnosticsHttpAccess(createPlatformCorePackageAssemblyHttpAccess(packages, createPlatformCoreHttpAccess(application)))));
        return contribution ? contribution.extendHttp(access) : access;
      } },
    openApiDocument: contribution ? contribution.extendOpenApi(document) : document });
}

const lifecycle = { provide: APP_INTERCEPTOR, useExisting: PlatformApplicationLifecycle };
const diagnostics = publicDiagnostics(PlatformLifecycleModule, false, AUTOMATION_DIAGNOSTIC_OPERATIONS);
function automation(diagnosticBridge: PlatformHostDiagnostics, platform: DynamicModule, contribution?: PlatformHostContribution["automation"]) {
  return PlatformAutomationModule.register({ imports: [platform, PlatformDatabaseModule, diagnosticBridge.runtime, ...(contribution?.imports ?? [])],
    provider: { provide: "public.automation", inject: [PlatformDatabaseClient, diagnosticBridge.recorderToken, PLATFORM_COMMERCE, ...(contribution?.inject ?? [])],
      useFactory: (database: PlatformDatabaseClient, recorder: PlatformDiagnosticRecorder, commerce: PlatformCommerceRuntime, ...dependencies: unknown[]) => {
        const identities = new PlatformIdentityRepository(database);
        const principals = new PlatformPrincipalAuthority<PublicDatabaseTransaction>(identities, Date.now,
          { read: (transaction, input) => identities.readCurrentIdentityInMysqlTransaction(transaction, input) });
        const retention = createCollaborationRetention<PublicDatabaseTransaction>();
        const runtime = createPlatformAutomation({ database, identities, principals, diagnostics: recorder,
          executionRetention: [retention.execution], eventRetention: [retention.event],
          cores: contribution?.useFactory(...dependencies), platform: commerce.events.participants(), worker: contribution?.worker });
        commerce.events.attach(runtime.handoff);
        return runtime;
      } } });
}

function collaboration(selectedAutomation: DynamicModule, contribution?: PlatformHostContribution["collaboration"]) {
  return PlatformCollaborationModule.register({ imports: [PlatformDatabaseModule, selectedAutomation, ...(contribution?.imports ?? [])],
    provider: { provide: "public.collaboration", inject: [PlatformDatabaseClient, PLATFORM_AUTOMATION, ...(contribution?.inject ?? [])],
      useFactory: (database: PlatformDatabaseClient, runtime: PlatformAutomationRuntime<PublicDatabaseTransaction>, ...dependencies: unknown[]) => {
        const identities = new PlatformIdentityRepository(database);
        const principals = new PlatformPrincipalAuthority<PublicDatabaseTransaction>(identities, Date.now,
          { read: (transaction, input) => identities.readCurrentIdentityInMysqlTransaction(transaction, input) });
        return createPlatformCollaboration({ database, principals, automation: runtime, cores: contribution?.useFactory(...dependencies) });
      } } });
}
const defaultPlatform = platformServer();
const defaultAutomation = automation(diagnostics.bridge, defaultPlatform);
@Module({ imports: [PlatformLifecycleModule, defaultPlatform, diagnostics.runtime, diagnostics.http, defaultAutomation,
  collaboration(defaultAutomation)], providers: [lifecycle] })
export class PlatformAppModule {}

@Module({})
class SelectedPlatformAppModule {}

export function createSelectedPlatformAppModule(contribution: PlatformHostContribution): DynamicModule {
  const platform = platformServer(contribution);
  const selectedDiagnostics = publicDiagnostics(PlatformLifecycleModule, true, [...AUTOMATION_DIAGNOSTIC_OPERATIONS, ...(contribution.diagnosticOperations ?? [])]);
  const selectedAutomation = automation(selectedDiagnostics.bridge, platform, contribution.automation);
  return { module: SelectedPlatformAppModule, imports: [PlatformLifecycleModule, platform, selectedDiagnostics.runtime, selectedDiagnostics.http,
    selectedAutomation, collaboration(selectedAutomation, contribution.collaboration),
    ...contribution.modules(platform, selectedDiagnostics.bridge, { runtime: selectedAutomation, token: PLATFORM_AUTOMATION })],
    providers: [lifecycle] };
}
