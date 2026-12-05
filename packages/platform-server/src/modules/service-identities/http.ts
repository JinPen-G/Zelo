/** 服务身份管理与受信静态操作HTTP。原人类Guard管理凭据，服务凭据只进入本模块登记路径。
 * 执行参加者复用原业务算法/收据；每次在原数据库事务内重新取得同一服务范围租约。 */
import { BadRequestException, Body, Controller, Get, Inject, Module, Param, Post, Put, Query, Req, UnauthorizedException,
  type CanActivate, type DynamicModule, type ExecutionContext, type FactoryProvider, type ModuleMetadata } from "@nestjs/common";
import { SERVICE_IDENTITY_REQUEST_SCHEMAS, ServiceIdentityIdSchema, ServiceOperationScopeSchema,
  type ServiceIdentityLease, type CoreServiceOperationTarget } from "@rental-os/core-contracts/service-identities";
import { SERVICE_IDENTITIES_PATH, SERVICE_IDENTITIES_PERMISSION } from "@rental-os/platform-contracts/service-identities";
import { enterRequestIdentity, getRequestIdentity, runWithRequestIdentity } from "../../common/request-identity";
import { matchableRequestPath } from "../../common/request-path";
import { hasEffectivePermission } from "../../permission-match";
import type { RegisteredCoreHttpAccess } from "../../platform-auth.guard";
import type { PreparedServiceCredential, ServiceIdentitiesApplication } from "./service";
import type { ServiceIdentityTransaction, ServiceIdentityDatabase } from "./store";
import { firstValueFrom, isObservable } from "rxjs";

export interface ServiceHttpOperation<Tx extends ServiceIdentityTransaction> {
  readonly coreId: string; readonly operation: string; readonly version: number;
  /** 仅负责结构映射；当前对象/字段/批准的最终判定仍在同一原事务的Core权威。 */
  parse(input: unknown): { target: Omit<CoreServiceOperationTarget, "coreId" | "operation" | "version">; value: unknown };
  invoke(transaction: Tx, lease: ServiceIdentityLease, value: unknown): Promise<unknown>;
}
interface ServiceRequest {
  method: string; url: string; headers: Record<string, string | string[] | undefined>; body?: unknown;
  rawHeaders?: readonly string[]; headersDistinct?: Readonly<Record<string, readonly string[] | undefined>>;
}
function assertUniqueServiceHeaders(request: ServiceRequest): void {
  // Node会丢弃重复Authorization；必须看原始头，不能以规范化后的单字符串证明唯一。
  for (const name of ["authorization", "x-zelo-tenant"]) {
    const distinct = request.headersDistinct?.[name], normalized = request.headers[name];
    let count = 0;
    const raw = request.rawHeaders ?? [];
    for (let index = 0; index + 1 < raw.length; index += 2) if (raw[index].toLowerCase() === name) count++;
    if (count > 1 || distinct && distinct.length > 1 || Array.isArray(normalized))
      throw new UnauthorizedException("认证请求头重复");
  }
}
export class ServiceIdentityHttpApplication<Tx extends ServiceIdentityTransaction> {
  private readonly operations: ReadonlyMap<string, ServiceHttpOperation<Tx>>;
  // 仅同一请求复用令牌计算；两次事务仍各自核对当前身份/凭据/范围，不缓存准入结果。
  private readonly prepared = new WeakMap<ServiceRequest, {
    authorization: string; tenantId: string; value: Promise<PreparedServiceCredential>;
  }>();
  constructor(readonly management: ServiceIdentitiesApplication<Tx>, private readonly database: ServiceIdentityDatabase<Tx>,
    operations: readonly ServiceHttpOperation<Tx>[]) {
    if (operations.length > 100) throw new Error("service_http_registration_limit");
    const entries = operations.map(op => {
      ServiceOperationScopeSchema.parse({ coreId: op.coreId, operation: op.operation, version: op.version, fields: [], objects: { mode: "tenant" } });
      return [`/integrations/services/${op.coreId}/${op.operation}/v${op.version}`, op] as const;
    });
    if (new Set(entries.map(([path]) => path)).size !== entries.length) throw new Error("service_http_duplicate");
    this.operations = new Map(entries);
  }
  registered(method: string, path: string) { return method === "POST" && this.operations.has(path); }
  private request(request: ServiceRequest) {
    assertUniqueServiceHeaders(request);
    const path = matchableRequestPath(request.url), operation = this.operations.get(path), authorization = request.headers.authorization;
    const tenantId = request.headers["x-zelo-tenant"];
    if (request.method.toUpperCase() !== "POST" || !operation || typeof authorization !== "string" || typeof tenantId !== "string"
      || !tenantId || tenantId.length > 191) throw new UnauthorizedException("服务入口或凭据无效");
    const parsed = operation.parse(request.body), target = { ...parsed.target, coreId: operation.coreId, operation: operation.operation, version: operation.version };
    return { operation, authorization, tenantId, parsed, target };
  }
  async authenticate(request: ServiceRequest) {
    try {
      const value = this.request(request), prepared = await this.credential(request, value);
      return await this.database.$transaction(tx => this.management.withPreparedCredential(tx, prepared, value.tenantId, value.target,
        async lease => lease.principal));
    } catch (error) { this.prepared.delete(request); throw error; }
  }
  async invoke(request: ServiceRequest) {
    let value: ReturnType<ServiceIdentityHttpApplication<Tx>["request"]>, prepared: PreparedServiceCredential;
    try { value = this.request(request); prepared = await this.credential(request, value); }
    finally { this.prepared.delete(request); }
    return this.database.$transaction(tx => this.management.withPreparedCredential(tx, prepared, value.tenantId, value.target,
      lease => runWithRequestIdentity({ kind: "service", audience: "service", tenantId: lease.principal.tenantId,
        principal: lease.principal, isSaasAdmin: false }, () => value.operation.invoke(tx, lease, value.parsed.value))));
  }
  private credential(request: ServiceRequest, value: { authorization: string; tenantId: string }) {
    const previous = this.prepared.get(request);
    if (previous?.authorization === value.authorization && previous.tenantId === value.tenantId) return previous.value;
    const prepared = this.management.prepareCredential(value.authorization, value.tenantId);
    this.prepared.set(request, { authorization: value.authorization, tenantId: value.tenantId, value: prepared });
    return prepared;
  }
}
export const PLATFORM_SERVICE_IDENTITIES = Symbol("platform.service-identities.runtime");
const parse = <T>(schema: { parse(value: unknown): T }, input: unknown): T => {
  try { return schema.parse(input); } catch { throw new BadRequestException("服务身份输入不符合正式合同"); }
};
@Controller(SERVICE_IDENTITIES_PATH)
export class ServiceIdentitiesController {
  constructor(@Inject(PLATFORM_SERVICE_IDENTITIES) private readonly runtime: ServiceIdentityHttpApplication<ServiceIdentityTransaction>) {}
  @Get() list(@Query() query: unknown) { return this.runtime.management.list(parse(SERVICE_IDENTITY_REQUEST_SCHEMAS.Query, query).cursor ?? null); }
  @Get("catalog") catalog() { return this.runtime.management.catalog(); }
  @Post() create(@Body() input: unknown) { return this.runtime.management.create(parse(SERVICE_IDENTITY_REQUEST_SCHEMAS.Create, input)); }
  @Put(":id") update(@Param("id") id: string, @Body() input: unknown) {
    const { revision, ...definition } = parse(SERVICE_IDENTITY_REQUEST_SCHEMAS.Update, input);
    return this.runtime.management.update(parse(ServiceIdentityIdSchema, id), revision, definition);
  }
  @Post(":id/rotate") rotate(@Param("id") id: string, @Body() input: unknown) {
    const value = parse(SERVICE_IDENTITY_REQUEST_SCHEMAS.Rotate, input);
    return this.runtime.management.rotate(parse(ServiceIdentityIdSchema, id), value.revision, value.expiresAt, value.overlapSeconds);
  }
  @Post(":id/revoke") revoke(@Param("id") id: string, @Body() input: unknown) {
    return this.runtime.management.revoke(parse(ServiceIdentityIdSchema, id), parse(SERVICE_IDENTITY_REQUEST_SCHEMAS.Revoke, input).revision);
  }
  @Post(":id/restore") restore(@Param("id") id: string, @Body() input: unknown) {
    const value = parse(SERVICE_IDENTITY_REQUEST_SCHEMAS.Restore, input);
    return this.runtime.management.restore(parse(ServiceIdentityIdSchema, id), value.revision, value.expiresAt);
  }
  @Post("release-expired") releaseExpired(@Body() input: unknown) {
    parse(SERVICE_IDENTITY_REQUEST_SCHEMAS.Empty, input ?? {}); return this.runtime.management.releaseExpired();
  }
}
@Controller("integrations/services")
export class ServiceOperationController {
  constructor(@Inject(PLATFORM_SERVICE_IDENTITIES) private readonly runtime: ServiceIdentityHttpApplication<ServiceIdentityTransaction>) {}
  @Post(":core/:operation/:version") invoke(@Req() request: ServiceRequest) { return this.runtime.invoke(request); }
}
@Module({})
export class PlatformServiceIdentitiesModule {
  static register<Tx extends ServiceIdentityTransaction>(options: { imports?: ModuleMetadata["imports"]; provider: FactoryProvider<ServiceIdentityHttpApplication<Tx>> }): DynamicModule {
    return { module: PlatformServiceIdentitiesModule, imports: options.imports, controllers: [ServiceIdentitiesController, ServiceOperationController],
      providers: [{ ...options.provider, provide: PLATFORM_SERVICE_IDENTITIES }], exports: [PLATFORM_SERVICE_IDENTITIES] };
  }
}
export function withServiceIdentityGuard<Tx extends ServiceIdentityTransaction>(previous: CanActivate, services: ServiceIdentityHttpApplication<Tx>): { canActivate(context: ExecutionContext): Promise<boolean> } {
  return { async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<ServiceRequest>(), path = matchableRequestPath(request.url);
    assertUniqueServiceHeaders(request);
    if (!services.registered(request.method.toUpperCase(), path)) {
      const header = request.headers.authorization;
      if (typeof header === "string" && /^Bearer\s+zsi1\./iu.test(header)) throw new UnauthorizedException("服务凭据不能进入人类或SaaS入口");
      const result = previous.canActivate(context);
      return isObservable(result) ? firstValueFrom(result) : result;
    }
    const principal = await services.authenticate(request);
    enterRequestIdentity({ kind: "service", audience: "service", tenantId: principal.tenantId, principal, isSaasAdmin: false });
    return true;
  } };
}
export function withServiceIdentityHttpAccess(previous: RegisteredCoreHttpAccess): RegisteredCoreHttpAccess {
  const matches = (method: string, path: string) => method === "GET" && [SERVICE_IDENTITIES_PATH, `${SERVICE_IDENTITIES_PATH}/catalog`].includes(path as typeof SERVICE_IDENTITIES_PATH)
    || method === "POST" && [SERVICE_IDENTITIES_PATH, `${SERVICE_IDENTITIES_PATH}/release-expired`].includes(path as typeof SERVICE_IDENTITIES_PATH)
    || method === "PUT" && new RegExp(`^${SERVICE_IDENTITIES_PATH}/[0-9a-f-]{36}$`, "u").test(path)
    || method === "POST" && new RegExp(`^${SERVICE_IDENTITIES_PATH}/[0-9a-f-]{36}/(?:rotate|revoke|restore)$`, "u").test(path);
  return { registered(method, path, audience) { return audience === "operator" && matches(method, path) || previous.registered(method, path, audience); },
    async authorize(method, path) {
      if (!matches(method, path)) return previous.authorize(method, path);
      const identity = getRequestIdentity();
      if (identity?.audience !== "operator" || !identity.userId || identity.isSaasAdmin
        || !hasEffectivePermission(identity.permissions ?? [], SERVICE_IDENTITIES_PERMISSION)) throw new UnauthorizedException("需要本租户原集成管理会话");
    } };
}
