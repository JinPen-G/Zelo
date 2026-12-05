/** 承运商连接管理加入原Core事务、当前账号和业务来源；服务凭据HTTP须由宿主另行真实装配。 */
import type { CorePrincipal } from "@rental-os/core-contracts";
import { MultimodalError } from "./contracts";
import { multimodalNative, type MultimodalSqlTransaction } from "./mysql";
import type { MultimodalAccess, MultimodalExecution, MultimodalRepository } from "./service";
import { createCarrierSources } from "./integrations/carrier-sources/source";
import { createCarrierSourceManagement } from "./integrations/carrier-sources/management";
import type { CarrierSourceNative, CarrierSourceOptions } from "./integrations/carrier-sources/ports";
import type { CarrierExecution, StoredCarrierReceipt } from "./integrations/carriers/ports";
import { MultimodalCarrierService, publicCarrierReceipt } from "./integrations/carriers/service";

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
