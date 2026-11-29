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

@Module({ imports: [PlatformDatabaseModule], providers: [{
  provide: PlatformApplicationLifecycle, inject: [PlatformDatabaseClient],
  useFactory: (database: PlatformDatabaseClient) => new PlatformApplicationLifecycle(database)
}], exports: [PlatformApplicationLifecycle] })
class PlatformLifecycleModule {}

const createOpenApi = () => createPlatformDiagnosticsOpenApi(createPlatformCorePackageOpenApi(createPlatformCoreOpenApi(createPlatformOpenApi())));

/** Optional modules extend the same public service instance, Guard, lifecycle and database. */
export interface PlatformHostContribution {
  /** 受控宿主静态贡献；不来自请求/模型，不在运行时注册或替换Recorder。 */
  diagnosticOperations?: readonly string[];
  extendHttp(access: RegisteredCoreHttpAccess): RegisteredCoreHttpAccess;
  extendOpenApi(document: ReturnType<typeof createOpenApi>): ReturnType<typeof createOpenApi>;
  modules(platform: DynamicModule, diagnostics: PlatformHostDiagnostics): readonly DynamicModule[];
}

function platformServer(contribution?: PlatformHostContribution) {
  const document = createOpenApi();
  return PlatformServerModule.register({ imports: [PlatformDatabaseModule, publicCoreModule, publicCorePackagesModule, PlatformLifecycleModule],
    inject: [PlatformDatabaseClient], useFactory: (database: PlatformDatabaseClient) => database,
    integrationBusiness: publicIntegrationBusiness,
    guardProvider: { provide: "public.request-guard", inject: [PlatformAuthGuard, PlatformApplicationLifecycle],
      useFactory: (guard: PlatformAuthGuard, lifecycle: PlatformApplicationLifecycle) => ({
        canActivate: (context: ExecutionContext) => lifecycle.runRequest(() => guard.canActivate(context))
      }) },
    coreHttpProvider: { provide: "public.core-http", inject: [CORE_HOST_APPLICATION, CORE_PACKAGE_ASSEMBLY],
      useFactory: (application: CoreHostHttpApplication, packages: CorePackageAssembly) => {
        const access = withPlatformDiagnosticsHttpAccess(createPlatformCorePackageAssemblyHttpAccess(packages, createPlatformCoreHttpAccess(application)));
        return contribution ? contribution.extendHttp(access) : access;
      } },
    openApiDocument: contribution ? contribution.extendOpenApi(document) : document });
}

const lifecycle = { provide: APP_INTERCEPTOR, useExisting: PlatformApplicationLifecycle };
const diagnostics = publicDiagnostics(PlatformLifecycleModule, false);

@Module({ imports: [PlatformLifecycleModule, platformServer(), diagnostics.runtime, diagnostics.http], providers: [lifecycle] })
export class PlatformAppModule {}

@Module({})
class SelectedPlatformAppModule {}

export function createSelectedPlatformAppModule(contribution: PlatformHostContribution): DynamicModule {
  const platform = platformServer(contribution);
  const selectedDiagnostics = publicDiagnostics(PlatformLifecycleModule, true, contribution.diagnosticOperations);
  return { module: SelectedPlatformAppModule, imports: [PlatformLifecycleModule, platform, selectedDiagnostics.runtime, selectedDiagnostics.http,
    ...contribution.modules(platform, selectedDiagnostics.bridge)],
    providers: [lifecycle] };
}
