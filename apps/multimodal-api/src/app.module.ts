/** 复用公共Auth/Guard/管理和Core授权入口；本应用只选择Core贡献与单一生命周期。 */
import { Module, type ExecutionContext } from "@nestjs/common";
import { APP_INTERCEPTOR } from "@nestjs/core";
import { CoreDeploymentLockSchema, type CoreDeploymentLock } from "@rental-os/core-contracts";
import { PlatformAuthGuard, PlatformServerModule, createPlatformOpenApi } from "@rental-os/platform-server";
import { CORE_HOST_APPLICATION, CoreHostModule, CoreHostPermissionStartup, createPlatformCoreHttpAccess,
  createPlatformCoreOpenApi, type CoreHostHttpApplication } from "@rental-os/platform-core-host";
import { PlatformDatabaseClient, PlatformDatabaseModule } from "@rental-os/platform-api/database";
import { MultimodalHttpModule } from "@rental-os/multimodal-core/nest";
import { createMultimodalOpenApi } from "@rental-os/multimodal-core";
import { composeMultimodalApplication } from "./assembly";
import { MultimodalApplicationLifecycle } from "./lifecycle";
export function multimodalApplicationModule(input: CoreDeploymentLock) {
  const lock = CoreDeploymentLockSchema.parse(input), token = Symbol("multimodal.host");
  type Assembly = ReturnType<typeof composeMultimodalApplication>;
  @Module({ imports: [PlatformDatabaseModule], providers: [{ provide: token, inject: [PlatformDatabaseClient],
    useFactory: (database: PlatformDatabaseClient) => composeMultimodalApplication(database, lock) }], exports: [token] })
  class Dependencies {}
  const core = CoreHostModule.register({ imports: [Dependencies], inject: [token], useFactory: (value: Assembly) => value.application,
    permissions: { inject: [token, PlatformDatabaseClient], useFactory: (_value: Assembly, database: PlatformDatabaseClient) =>
      new CoreHostPermissionStartup({ database, manifests: lock.cores.map(pin => pin.manifest) }) } });
  @Module({ imports: [PlatformDatabaseModule, core], providers: [{ provide: MultimodalApplicationLifecycle,
    inject: [PlatformDatabaseClient, CoreHostPermissionStartup], useFactory: (database: PlatformDatabaseClient, permissions: CoreHostPermissionStartup) =>
      new MultimodalApplicationLifecycle(database, permissions) }], exports: [MultimodalApplicationLifecycle] })
  class Lifecycle {}
  const platform = PlatformServerModule.register({ imports: [PlatformDatabaseModule, core, Lifecycle], inject: [PlatformDatabaseClient],
    useFactory: (database: PlatformDatabaseClient) => database,
    guardProvider: { provide: "multimodal.guard", inject: [PlatformAuthGuard, MultimodalApplicationLifecycle],
      useFactory: (guard: PlatformAuthGuard, lifecycle: MultimodalApplicationLifecycle) => ({
        canActivate: (context: ExecutionContext) => lifecycle.runRequest(() => guard.canActivate(context)) }) },
    coreHttpProvider: { provide: "multimodal.http", inject: [CORE_HOST_APPLICATION], useFactory: (application: CoreHostHttpApplication) => createPlatformCoreHttpAccess(application) },
    openApiDocument: createPlatformCoreOpenApi(createPlatformOpenApi(), [{ manifest: lock.cores[0].manifest, contribution: createMultimodalOpenApi() }]) });
  const business = MultimodalHttpModule.registerFactory({ imports: [Dependencies], inject: [token], useFactory: (value: Assembly) => value.multimodal });
  @Module({ imports: [Lifecycle, platform, business], providers: [{ provide: APP_INTERCEPTOR, useExisting: MultimodalApplicationLifecycle }] })
  class MultimodalApplicationModule {}
  return MultimodalApplicationModule;
}
