/** 运输页面只使用公共页面宿主和当前授权；显示名称不参与服务端判断。 */
import { corePageKey, resolveCorePageLocation } from "@rental-os/core-contracts";
import { useCorePageHost } from "@rental-os/platform-admin/core";
import { DataTableStatus } from "@rental-os/platform-admin/ui";
import type { TransportRecord } from "../../src/transport-resources/contracts";
export const kindLabels = { node: "公共节点", reference_route: "参考线路", service_route: "企业服务线路", resource: "运输资源", schedule: "班期与容量" };
export const modeLabels = { road: "公路", rail: "铁路", water: "水运", air: "航空" };
export const stateLabels = { draft: "草稿", in_review: "待公共审核", published: "已发布", withdrawn: "已撤回", deleted: "已删除草稿" };
export const resourceLabels = { road_vehicle: "公路车辆", road_trailer: "挂车", road_driver: "驾驶员", water_vessel: "船舶", rail_wagon: "铁路车皮", air_quota: "航空配额" };
export const nodeLabels = { factory: "工厂／货场", rail_station: "铁路站", port: "港口", airport: "机场", warehouse: "仓库", transfer: "中转站", delivery: "交货地" };
export const unitLabels = { tonne: "吨", m3: "立方米", teu: "标准箱位", wagon: "车皮", kg: "千克", piece: "件", vehicle: "车辆" };
export const sourceLabels = { self_owned: "自有资源", contracted: "签约采购", enterprise_report: "企业申报", external_source: "外部来源资料" };
export const confirmationLabels = { unconfirmed: "待确认", confirmed: "已有真实确认", unknown: "确认结果未知" };
export const capacityLabels = { owned_total: "自有总量", confirmed_share: "本企业已确认采购份额", reported: "申报能力" };
export const actionLabels = { publish: "发布资料", submit_review: "提交公共审核", approve: "通过公开信息审核", reject: "退回补充资料", withdraw: "撤回发布或审核", delete_draft: "删除未使用草稿" };
export const options = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));
export const permit = (permission: string) => { const [resource, action] = permission.split(":"); return [{ resource, action }]; };
export const destination = (pageId: string, params: Record<string, string> = {}) => ({ coreId: "multimodal", pageId, params });
export const at = (value: string | null | undefined) => value ? new Date(value).toLocaleString() : "未提供";
export const listDestination = (record: Pick<TransportRecord, "enterpriseId" | "kind">) => record.enterpriseId
  ? destination("transport-enterprise", { enterpriseId: record.enterpriseId, kind: record.kind }) : destination("transport-public", { kind: record.kind });
export function TransportStatus({ state }: { state: TransportRecord["state"] }) {
  return <DataTableStatus tone={state === "published" ? "success" : state === "in_review" ? "warning" : "neutral"}>{stateLabels[state]}</DataTableStatus>;
}
export function useTransportNavigation() {
  const host = useCorePageHost();
  return { host, params: host.params ?? {}, can: (permission: string) => host.canAccess("multimodal", permit(permission)),
    navigate: (pageId: string, params: Record<string, string> = {}) => {
      const target = host.pages.get(corePageKey("multimodal", pageId));
      if (!target || !host.canAccess("multimodal", target.definition.permissions)) throw new Error("当前页面不可用");
      host.navigate(resolveCorePageLocation(host.pages, destination(pageId, params)));
    } };
}
