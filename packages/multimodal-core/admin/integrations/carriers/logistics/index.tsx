/** 中心合并原carrierPages与本贡献；无新Shell、QueryClient、认证或外部模拟控制台。 */
import type { ComponentType } from "react";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import { CarrierLogisticsPage } from "./query";
import { CarrierLogisticsReviewPage } from "./review";
import { permit } from "./shared";
export { CarrierLogisticsPanel } from "./query";
export { CarrierLogisticsReviewPanel } from "./review";
export function carrierLogisticsPages(): CoreAdminContribution<ComponentType>["pages"] {
  return [
    { id: "carrier-logistics", path: "/carrier-integrations/enterprises/:enterpriseId/:connectionId/logistics", title: "运输执行查询", parent: "carrier-integrations", permissions: permit("carrier-integrations:read"), component: CarrierLogisticsPage },
    { id: "carrier-logistics-review", path: "/carrier-integrations/enterprises/:enterpriseId/:connectionId/logistics/review", title: "原号与差异核对", parent: "carrier-integrations", permissions: permit("carrier-integrations:read"), component: CarrierLogisticsReviewPage }
  ];
}
