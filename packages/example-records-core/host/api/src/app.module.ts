/** 原公共服务、Guard、Core管理和业务共用同一数据库/生命周期；只登记权限目录，不授角色。 */
import { Module, type ExecutionContext } from "@nestjs/common";
import { APP_INTERCEPTOR } from "@nestjs/core";
import { CoreDeploymentLockSchema, type CoreDeploymentLock } from "@rental-os/core-contracts";
import { PlatformAuthGuard, PlatformServerModule, createPlatformOpenApi } from "@rental-os/platform-server";
import { CORE_HOST_APPLICATION, CoreHostModule, CoreHostPermissionStartup, createPlatformCoreHttpAccess,
  createPlatformCoreOpenApi, type CoreHostHttpApplication } from "@rental-os/platform-core-host";
import { PlatformDatabaseClient, PlatformDatabaseModule } from "@rental-os/platform-api/database";
import { TenantIntegrationService } from "@rental-os/platform-server/tenant-integration";
import { composeRecordsDiscussion } from "./files";
import { createOpenApi } from "@rental-os/example-records-core";
import { composeApplication } from "./assembly";
import { CoreApplicationLifecycle } from "./lifecycle";
import { createBusinessHttpModule } from "@rental-os/platform-server/business-components";
import { RECORD_OBJECT } from "@rental-os/example-records-core/business-definition";
import { createPlatformDiagnosticsRuntime, type PlatformDiagnosticRecorder } from "@rental-os/platform-server/diagnostics";
import { AUTOMATION_DIAGNOSTIC_OPERATIONS, PlatformAutomationModule, createPlatformAutomationOpenApi,
  withPlatformAutomationHttpAccess } from "@rental-os/platform-server/automation";

export function coreApplicationModule(input: CoreDeploymentLock) {
  const lock = CoreDeploymentLockSchema.parse(input), assembledToken = Symbol("example-records.host-assembly");
  const diagnostics = createPlatformDiagnosticsRuntime({ operations: AUTOMATION_DIAGNOSTIC_OPERATIONS });
  type Assembly = ReturnType<typeof composeApplication>;
  @Module({ imports: [PlatformDatabaseModule, diagnostics.runtime], providers: [{ provide: assembledToken, inject: [PlatformDatabaseClient, diagnostics.recorderToken],
    useFactory: (database: PlatformDatabaseClient, recorder: PlatformDiagnosticRecorder) => composeApplication(database, lock, { diagnostics: recorder }) }], exports: [assembledToken] })
  class DependenciesModule {}
  const coreModule = CoreHostModule.register({ imports: [DependenciesModule], inject: [assembledToken],
    useFactory: (assembly: Assembly) => assembly.application,
    permissions: { inject: [assembledToken, PlatformDatabaseClient],
      useFactory: (_assembly: Assembly, database: PlatformDatabaseClient) => new CoreHostPermissionStartup({ database,
        manifests: lock.cores.map(pin => pin.manifest) }) } });
  @Module({ imports: [PlatformDatabaseModule, coreModule], providers: [{ provide: CoreApplicationLifecycle,
    inject: [PlatformDatabaseClient, CoreHostPermissionStartup], useFactory: (database: PlatformDatabaseClient, permissions: CoreHostPermissionStartup) =>
      new CoreApplicationLifecycle(database, permissions) }], exports: [CoreApplicationLifecycle] })
  class LifecycleModule {}
  const platform = PlatformServerModule.register({
    imports: [PlatformDatabaseModule, coreModule, LifecycleModule], inject: [PlatformDatabaseClient],
    useFactory: (database: PlatformDatabaseClient) => database,
    guardProvider: { provide: "example-records.request-guard", inject: [PlatformAuthGuard, CoreApplicationLifecycle],
      useFactory: (guard: PlatformAuthGuard, lifecycle: CoreApplicationLifecycle) => ({
        canActivate: (context: ExecutionContext) => lifecycle.runRequest(() => guard.canActivate(context)) }) },
    coreHttpProvider: { provide: "example-records.core-http", inject: [CORE_HOST_APPLICATION],
      useFactory: (application: CoreHostHttpApplication) => withPlatformAutomationHttpAccess(createPlatformCoreHttpAccess(application)) },
    openApiDocument: createPlatformAutomationOpenApi(createPlatformCoreOpenApi(createPlatformOpenApi(), [{ manifest: lock.cores[0].manifest, contribution: createOpenApi() }]))
  });
  const components = createBusinessHttpModule(RECORD_OBJECT, { imports: [DependenciesModule, PlatformDatabaseModule, platform],
    inject: [assembledToken, PlatformDatabaseClient, TenantIntegrationService],
    useFactory: (assembly: Assembly, database: PlatformDatabaseClient, integrations: TenantIntegrationService) => ({ ...assembly.core,
      discussion: composeRecordsDiscussion(assembly.core, database, integrations) }) });
  const automation = PlatformAutomationModule.register({ imports: [DependenciesModule], provider: { provide: "example-records.automation",
    inject: [assembledToken], useFactory: (assembly: Assembly) => assembly.automation } });
  @Module({ imports: [LifecycleModule, platform, components, automation], providers: [{ provide: APP_INTERCEPTOR, useExisting: CoreApplicationLifecycle }] })
  class ApplicationModule {}
  return ApplicationModule;
}
