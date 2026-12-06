/** 浏览器与普通HTTP登记共用的静态路由贡献；不加载服务工厂、Nest或原仓储。 */
import { MULTIMODAL_CARRIER_LOGISTICS_HTTP } from "../integrations/carrier-logistics/http";

const carrierLogisticsHttp = {
  id: "carrier-logistics", http: MULTIMODAL_CARRIER_LOGISTICS_HTTP
} as const;
export const MULTIMODAL_SUBDOMAIN_HTTP_MODULES = [carrierLogisticsHttp] as const;
export const MULTIMODAL_SUBDOMAIN_HTTP: typeof MULTIMODAL_CARRIER_LOGISTICS_HTTP = Object.assign({},
  ...MULTIMODAL_SUBDOMAIN_HTTP_MODULES.map(module => module.http));
