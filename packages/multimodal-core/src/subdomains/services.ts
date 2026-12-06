/** 服务工厂静态聚合独立于HTTP/控制器声明，避免原仓储回读服务时提前求值模块。 */
import { createCarrierLogisticsServices, type CarrierLogisticsModuleContext,
  type CarrierLogisticsModuleServices } from "../integrations/carrier-logistics/services";

export const MULTIMODAL_SUBDOMAIN_SERVICE_FACTORIES = [createCarrierLogisticsServices] as const;
export type MultimodalSubdomainContext = CarrierLogisticsModuleContext;
export type MultimodalSubdomainServices = CarrierLogisticsModuleServices;
export function createMultimodalSubdomainServices(context: MultimodalSubdomainContext): MultimodalSubdomainServices {
  return Object.assign({}, ...MULTIMODAL_SUBDOMAIN_SERVICE_FACTORIES.map(create => create(context)));
}
