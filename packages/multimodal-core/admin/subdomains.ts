/** 子域页面只静态聚合公开浏览器贡献；不加载服务端模块或建立第二套Shell与会话。 */
import type { ComponentType } from "react";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import type { CoreAdminPageAction } from "@rental-os/platform-admin/core";
import { carrierLogisticsPages } from "./integrations/carriers/logistics";
import { refundApplicationPages, refundApplicationEnterpriseActions } from "./settlements/refund-applications";

export const MULTIMODAL_SUBDOMAIN_ADMIN = [{ id: "carrier-logistics", createPages: carrierLogisticsPages },
  { id: "finance-refund-applications", createPages: refundApplicationPages, enterpriseActions: refundApplicationEnterpriseActions }] as const;
export function createMultimodalSubdomainPages(): CoreAdminContribution<ComponentType>["pages"] {
  return MULTIMODAL_SUBDOMAIN_ADMIN.flatMap(module => module.createPages());
}
export function createMultimodalSubdomainEnterpriseActions(enterpriseId: string): CoreAdminPageAction<unknown>[] {
  return MULTIMODAL_SUBDOMAIN_ADMIN.flatMap(module => "enterpriseActions" in module ? module.enterpriseActions(enterpriseId) : []);
}
