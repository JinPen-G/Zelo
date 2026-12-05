/** 承运商连接管理加入原Core事务、当前账号和业务来源；服务凭据HTTP须由宿主另行真实装配。 */
import type { CorePrincipal } from "@rental-os/core-contracts";
import type { ServiceIdentityParticipants } from "@rental-os/platform-server/service-identities";
import { HttpException } from "@nestjs/common";
import { ZodError } from "zod";
import { MultimodalError } from "./contracts";
import { createMysqlMultimodalRepository, lockMultimodalTenant, multimodalNative, type MultimodalSqlTransaction } from "./mysql";
import type { MultimodalAccess, MultimodalExecution, MultimodalRepository } from "./service";
import { createCarrierSources } from "./integrations/carrier-sources/source";
import { createCarrierSourceManagement } from "./integrations/carrier-sources/management";
import type { CarrierSourceNative, CarrierSourceOptions } from "./integrations/carrier-sources/ports";
import type { CarrierExecution, StoredCarrierReceipt } from "./integrations/carriers/ports";
import { MultimodalCarrierService, publicCarrierReceipt } from "./integrations/carriers/service";
import { createCarrierServiceParticipants } from "./integrations/carriers/participants";

function serviceFailure(error: unknown): never {
  if (error instanceof ZodError) throw new HttpException({ code: "input_invalid", message: "请核对原服务请求资料" }, 400);
  if (error instanceof MultimodalError) throw new HttpException({ code: error.code, message: error.message },
    error.code === "denied" ? 403 : error.code === "not_found" ? 404 : 409);
  throw error;
}
async function serviceResult<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (error) { return serviceFailure(error); }
}
/** 公共凭据运行器已持有原Tenant/服务身份锁；仅登记已有真实领域参加者的查询。 */
export function createCarrierServiceIdentityParticipants<Tx extends CarrierSourceNative & MultimodalSqlTransaction>(
  service: MultimodalCarrierService<CarrierSourceNative>, assertBoundIn: (native: Tx, tenantId: string) => Promise<void>
): ServiceIdentityParticipants<Tx> {
  const prepared = createCarrierServiceParticipants({ service, async joinIn(native, tenantId, write) {
    if (write || "$transaction" in native) throw new MultimodalError("denied", "当前服务入口只接受原事务查询");
    const tx = native as Tx;
    await assertBoundIn(tx, tenantId);
    await lockMultimodalTenant(tx, tenantId, false);
    return { native, tenantId, store: createMysqlMultimodalRepository(tx, tenantId) };
  } });
  // 原命令参加者尚未就绪，不在公共授权目录或HTTP中发布空执行器。
  const fields = [...new Set([...service.operations.values()].filter(value => value.capability.kind === "query").flatMap(value => value.capability.fields))];
  return { cores: [{ ...prepared.authority, operations: prepared.authority.operations.filter(value => value.id === "carrier.query").map(value => ({ ...value, fields })),
    assertGrant: (tx, value) => serviceResult(() => prepared.authority.assertGrant(tx, value)),
    assertCurrent: (tx, principal, scope, target) => serviceResult(() => prepared.authority.assertCurrent(tx, principal, scope, target)) }],
    operations: prepared.operations.filter(value => value.operation === "carrier.query").map(operation => ({ ...operation,
      parse(input) { try { return operation.parse(input); } catch (error) { return serviceFailure(error); } },
      invoke: (tx, lease, value) => serviceResult(() => operation.invoke(tx, lease, value)) })) };
}

export interface CarrierManagementHost {
  authentication: CarrierSourceOptions<CarrierSourceNative>["authentication"];
  transaction(native: MultimodalSqlTransaction): CarrierSourceNative;
  /** 原服务凭据路由已挂载时才由薄宿主供给；缺失不能把管理接线显示为业务已接通。 */
  assertServiceTransportIn?(native: CarrierSourceNative): Promise<void>;
}
export function createCarrierManagement(execution: MultimodalExecution, host: CarrierManagementHost, clock: () => Date) {
  const context = (store: MultimodalRepository, access: MultimodalAccess, principal: CorePrincipal) => {
    const native = multimodalNative(store), transaction = host.transaction(native);
    if (!Object.is(transaction, native)) throw new MultimodalError("denied", "承运商管理必须参加原Native事务");
    return { native: transaction, tenantId: access.tenantId, store, access, principal };
  };
  const participant: CarrierExecution<CarrierSourceNative> = {
    run: (request, work) => execution.run(request, (store, access) => work(context(store, access, request.principal)))
  };
  const options: CarrierSourceOptions<CarrierSourceNative> = { authentication: host.authentication, async repositoriesIn(current) {
    const store = current.store as MultimodalRepository;
    if (!Object.is(multimodalNative(store), current.native)) throw new MultimodalError("denied", "承运商来源须读取同一原仓储");
    return { native: current.native, tenantId: current.tenantId, orders: store.orders, directory: store.directory };
  } };
  const source = createCarrierSources(options);
  const service = new MultimodalCarrierService(participant, { ...source.sources, async assertConnectionIn(current, connection, purpose) {
    if (purpose !== "original_receipt") {
      if (!host.assertServiceTransportIn) throw new MultimodalError("state_conflict", "原服务身份HTTP尚未挂载，连接草稿可保存");
      await host.assertServiceTransportIn(current.native);
    }
    await source.sources.assertConnectionIn!(current, connection, purpose);
  } }, source.operations, clock);
  return { service, choices: createCarrierSourceManagement(options, participant, source),
    async receiptIn(current: { store: MultimodalRepository; access: MultimodalAccess; principal: CorePrincipal }, receipt: StoredCarrierReceipt) {
      await service.assertReceiptIn(context(current.store, current.access, current.principal), receipt);
      return publicCarrierReceipt(receipt);
    }
  };
}
