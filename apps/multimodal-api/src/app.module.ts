/** 复用公共Auth/Guard/管理和Core授权入口；本应用只选择Core贡献与单一生命周期。 */
import { Module, type ExecutionContext } from "@nestjs/common";
import { APP_INTERCEPTOR, ModuleRef } from "@nestjs/core";
import { ConfigService } from "@nestjs/config";
import { CoreDeploymentLockSchema, type CoreDeploymentLock } from "@rental-os/core-contracts";
import { PlatformAuthGuard, PlatformAuthenticationRepository, PlatformServerModule, SecretBox, createPlatformOpenApi } from "@rental-os/platform-server";
import { createPlatformWebhooks, createWebhooksOpenApi, PlatformWebhooksModule, PLATFORM_WEBHOOKS, withWebhookGuard,
  withWebhookHttpAccess, type WebhookHttpRuntime } from "@rental-os/platform-server/external-webhooks";
import { PlatformClientAuthModule, PlatformClientAuthService, createPlatformClientAuthOpenApi, withPlatformClientGuard } from "@rental-os/platform-server/client-auth";
import { PLATFORM_COMMERCE, type PlatformCommerceRuntime } from "@rental-os/platform-server/commerce";
import { createPlatformServiceIdentities, createServiceIdentitiesOpenApi, serviceIdentityCommerceAuthority,
  PlatformServiceIdentitiesModule, PLATFORM_SERVICE_IDENTITIES, withServiceIdentityGuard, withServiceIdentityHttpAccess,
  type ServiceIdentityHttpApplication } from "@rental-os/platform-server/service-identities";
import { CORE_HOST_APPLICATION, CoreHostModule, CoreHostPermissionStartup, createPlatformCoreHttpAccess,
  createPlatformCoreOpenApi, type CoreHostHttpApplication } from "@rental-os/platform-core-host";
import { PlatformDatabaseClient, PlatformDatabaseModule, type PublicDatabaseTransaction } from "@rental-os/platform-api/database";
import { MultimodalHttpModule } from "@rental-os/multimodal-core/nest";
import { createMultimodalOpenApi, createMultimodalServiceOpenApi } from "@rental-os/multimodal-core";
import { composeMultimodalApplication, type MultimodalClientAiData } from "./assembly";
import { MultimodalApplicationLifecycle } from "./lifecycle";
import { TenantIntegrationService } from "@rental-os/platform-server/tenant-integration";
export function multimodalApplicationModule(input: CoreDeploymentLock, clientAi?: MultimodalClientAiData) {
  const lock = CoreDeploymentLockSchema.parse(input), token = Symbol("multimodal.host");
  type Assembly = ReturnType<typeof composeMultimodalApplication>;
  @Module({ imports: [PlatformDatabaseModule], providers: [{ provide: token, inject: [PlatformDatabaseClient, ModuleRef],
    useFactory: (database: PlatformDatabaseClient, modules: ModuleRef) => composeMultimodalApplication(database, lock,
      () => modules.get<ServiceIdentityHttpApplication<PublicDatabaseTransaction>>(PLATFORM_SERVICE_IDENTITIES, { strict: false }),
      () => modules.get(TenantIntegrationService, { strict: false }),
      () => modules.get<WebhookHttpRuntime<PublicDatabaseTransaction>>(PLATFORM_WEBHOOKS, { strict: false }), clientAi) }], exports: [token] })
  class Dependencies {}
  const core = CoreHostModule.register({ imports: [Dependencies], inject: [token], useFactory: (value: Assembly) => value.application,
    permissions: { inject: [token, PlatformDatabaseClient], useFactory: (_value: Assembly, database: PlatformDatabaseClient) =>
      new CoreHostPermissionStartup({ database, manifests: lock.cores.map(pin => pin.manifest) }) } });
  @Module({ imports: [PlatformDatabaseModule, core], providers: [{ provide: MultimodalApplicationLifecycle,
    inject: [PlatformDatabaseClient, CoreHostPermissionStartup], useFactory: (database: PlatformDatabaseClient, permissions: CoreHostPermissionStartup) =>
      new MultimodalApplicationLifecycle(database, permissions) }], exports: [MultimodalApplicationLifecycle] })
  class Lifecycle {}
  const platform = PlatformServerModule.register({ imports: [PlatformDatabaseModule, core, Lifecycle, Dependencies], inject: [PlatformDatabaseClient],
    useFactory: (database: PlatformDatabaseClient) => database,
    commerce: { allowSelfService: false, allowLocalHttp: false, serviceIdentityAuthorities: [serviceIdentityCommerceAuthority()] },
    guardProvider: { provide: "multimodal.guard", inject: [PlatformAuthGuard, MultimodalApplicationLifecycle, ModuleRef, token],
      useFactory: (guard: PlatformAuthGuard, lifecycle: MultimodalApplicationLifecycle, modules: ModuleRef, value: Assembly) => ({
        canActivate: (context: ExecutionContext) => lifecycle.runRequest(async () => {
          const ordinary = withPlatformClientGuard(guard, modules.get(PlatformClientAuthService, { strict: false }), value.clientHttp);
          return withWebhookGuard(withServiceIdentityGuard(ordinary,
            modules.get<ServiceIdentityHttpApplication<PublicDatabaseTransaction>>(PLATFORM_SERVICE_IDENTITIES, { strict: false }))).canActivate(context);
        }) }) },
    coreHttpProvider: { provide: "multimodal.http", inject: [CORE_HOST_APPLICATION], useFactory: (application: CoreHostHttpApplication) => withWebhookHttpAccess(withServiceIdentityHttpAccess(createPlatformCoreHttpAccess(application))) },
    openApiDocument: createWebhooksOpenApi(createMultimodalServiceOpenApi(createServiceIdentitiesOpenApi(createPlatformClientAuthOpenApi(
      createPlatformCoreOpenApi(createPlatformOpenApi(), [{ manifest: lock.cores[0].manifest, contribution: createMultimodalOpenApi() }]))))) });
  const clientIdentity = PlatformClientAuthModule.register({ imports: [platform, PlatformDatabaseModule],
    provider: { inject: [PlatformAuthenticationRepository, ConfigService, PlatformDatabaseClient],
      useFactory: (authentication: PlatformAuthenticationRepository, config: ConfigService, database: PlatformDatabaseClient) =>
        new PlatformClientAuthService(authentication, config, undefined, undefined, database) } });
  const business = MultimodalHttpModule.registerFactory({ imports: [Dependencies], inject: [token], useFactory: (value: Assembly) => value.multimodal });
  const serviceIdentity = PlatformServiceIdentitiesModule.register({ imports: [platform, PlatformDatabaseModule, Dependencies],
    provider: { provide: "multimodal.service-identities", inject: [PlatformDatabaseClient, PlatformAuthenticationRepository, PLATFORM_COMMERCE, token],
      useFactory: (database: PlatformDatabaseClient, authentication: PlatformAuthenticationRepository, commerce: PlatformCommerceRuntime, value: Assembly) =>
        createPlatformServiceIdentities({ database, authentication, commerce, participants: value.multimodal.carrierServiceIdentities }) } });
  const webhooks = PlatformWebhooksModule.register<PublicDatabaseTransaction>({ imports: [platform, PlatformDatabaseModule, Dependencies, serviceIdentity],
    provider: { provide: "multimodal.webhooks", inject: [PlatformDatabaseClient, PlatformAuthenticationRepository, PLATFORM_SERVICE_IDENTITIES, SecretBox, token],
      useFactory: (database: PlatformDatabaseClient, authentication: PlatformAuthenticationRepository,
        services: ServiceIdentityHttpApplication<PublicDatabaseTransaction>, secrets: SecretBox, value: Assembly) =>
        createPlatformWebhooks({ database, authentication, services: services.management, secrets,
          connectors: [value.multimodal.carrierWebhookConnector] }) } });
  @Module({ imports: [Lifecycle, platform, clientIdentity, serviceIdentity, webhooks, business], providers: [{ provide: APP_INTERCEPTOR, useExisting: MultimodalApplicationLifecycle }] })
  class MultimodalApplicationModule {}
  return MultimodalApplicationModule;
}
