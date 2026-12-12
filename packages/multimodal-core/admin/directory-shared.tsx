/** 主体页面只组合底座公开组件与已登记路由；数据范围、金额和资格由Core服务确定。 */
import { corePageKey, resolveCorePageLocation } from "@rental-os/core-contracts";
import { useCorePageHost } from "@rental-os/platform-admin/core";
import { DataTableStatus } from "@rental-os/platform-admin/ui";
import type { Party } from "@rental-os/multimodal-core/contracts";
export const scopeLabels = { road: "公路", rail: "铁路", water: "水运", air: "航空", warehouse: "仓储", customs: "通关", handling: "装卸", "dangerous-goods": "特殊货物" };
export const memberLabels = { administrator: "客户管理员", business: "业务办理", finance: "账单与发票", viewer: "查询" };
export const qualificationLabels = { "business-license": "主体证明", transport: "运输资格", service: "服务资格", "special-cargo": "特殊货物资格", insurance: "保险资料", other: "其他证明" };
export const stateLabels: Record<string, string> = { draft: "草稿", active: "启用", inactive: "停用新增业务", deleted: "已删除草稿",
  verified: "人工已核验", disabled: "已停用", revoked: "已撤销", unverified: "待核验", valid: "有效", expired: "已到期", "not-yet-valid": "未生效" };
export const options = (values: Record<string, string>) => Object.entries(values).map(([value, label]) => ({ value, label }));
export const permit = (permission: string) => { const [resource, action] = permission.split(":"); return [{ resource, action }]; };
export const destination = (pageId: string, params: Record<string, string> = {}) => ({ coreId: "multimodal", pageId, params });
export const partyDestination = (kind: Party["kind"], enterpriseId: string, partyId: string) =>
  destination(kind === "customer" ? "shipper-detail" : "carrier-party-detail", { enterpriseId, partyId });
export const enterpriseQualifications = (enterpriseId: string) => destination("enterprise-qualifications", { enterpriseId });
export const partyQualifications = (kind: Party["kind"], enterpriseId: string, partyId: string) =>
  destination(kind === "customer" ? "shipper-qualifications" : "carrier-qualifications", { enterpriseId, partyId });
export function DirectoryStatus({ state }: { state: string }) { return <DataTableStatus variant="soft" tone={["active", "verified", "valid"].includes(state)
  ? "success" : ["expired", "revoked"].includes(state) ? "error" : ["draft", "unverified", "not-yet-valid"].includes(state) ? "warning" : "neutral"}>{stateLabels[state] ?? state}</DataTableStatus>; }
export function useDirectoryNavigation() {
  const host = useCorePageHost();
  return { host, params: host.params ?? {}, can: (permission: string) => host.canAccess("multimodal", permit(permission)),
    navigate: (pageId: string, params: Record<string, string> = {}) => {
      const target = host.pages.get(corePageKey("multimodal", pageId));
      if (!target || !host.canAccess("multimodal", target.definition.permissions)) throw new Error("当前页面不可用");
      host.navigate(resolveCorePageLocation(host.pages, destination(pageId, params)));
    } };
}
