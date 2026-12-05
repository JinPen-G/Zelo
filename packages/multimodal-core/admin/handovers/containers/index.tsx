/** 箱货与轨迹模块入口；列表、办理和装拆共享公共后台结构，外部未接入明确显示。 */
import { useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import { Alert, Button, CoreList, CorePage, DataTableText, useCoreRequest } from "@rental-os/platform-admin/core";
import { Tabs } from "@rental-os/platform-admin/ui";
import { EnterprisePage, type Enterprise } from "@rental-os/multimodal-core/contracts";
import { ContainerPage, type ContainerRecord, type ContainerRecordKind } from "../../../src/handovers/containers/contracts";
import { at, destination, kinds, permit, states, useContainerNavigation } from "./shared";
import { ContainerEditorPage } from "./editor";
import { ContainerDetailPage } from "./detail";
import { PackingPage } from "./packing";
function Home() {
  const { request, queryKey } = useCoreRequest(), { can, navigate } = useContainerNavigation(), [offset, setOffset] = useState(0), [limit, setLimit] = useState(20);
  const key = [...queryKey, "container-enterprises", offset, limit], query = useQuery({ queryKey: key, enabled: can("enterprise:read"), queryFn: async ({ signal }) => EnterprisePage.parse(await request("/enterprise-pages", { signal, params: { offset, limit } })) });
  return <CorePage title="箱货与轨迹" summary="原箱唯一登记，装拆区间关联真实货物；定位记录不代替交接或签收。">{can("enterprise:read") ? <CoreList<Enterprise> query={query} queryKey={key} rowKey="id"
    pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }} columns={[{ title: "企业", key: "enterprise", render: (_, row) => <DataTableText primary={row.legalName} secondary={row.creditCode} /> },
      { title: "操作", key: "actions", render: (_, row) => <Button onClick={() => navigate("containers-enterprise", { enterpriseId: row.id })}>箱货与轨迹</Button> }]} /> : <Alert type="info" title="缺少当前企业目录读取权限" />}</CorePage>;
}
function EnterpriseContainers() {
  const { params } = useContainerNavigation(); return <Enterprise key={params.enterpriseId} />;
}
function Enterprise() {
  const { params, navigate } = useContainerNavigation(), { enterpriseId } = params, { request, queryKey } = useCoreRequest(), [kind, setKind] = useState<ContainerRecordKind>("container"),
    [offset, setOffset] = useState(0), [limit, setLimit] = useState(20), key = [...queryKey, "container-records", enterpriseId, kind, offset, limit];
  const query = useQuery({ queryKey: key, queryFn: async ({ signal }) => ContainerPage.parse(await request(`/enterprises/${enterpriseId}/containers/records`, { signal, params: { kind, offset, limit } })) });
  return <CorePage title="箱货与轨迹" summary="来源轨迹为人工或文档登记，外部定位未接入；无坐标不绘制虚假连续轨迹。" actions={[
    { id: "back", kind: "navigate", label: "选择企业", slot: "navigation", to: destination("containers") },
    { id: "create", kind: "navigate", label: "登记原箱", permissions: permit("handovers:manage"), to: destination("containers-edit", { enterpriseId, recordId: "new", mode: "container" }) },
    { id: "pack", kind: "navigate", label: "办理装箱", permissions: permit("handovers:manage"), to: destination("containers-pack", { enterpriseId }) },
    { id: "tracking", kind: "navigate", label: "登记来源轨迹", permissions: permit("handovers:manage"), to: destination("containers-edit", { enterpriseId, recordId: "new", mode: "tracking" }) }
  ]}><Tabs activeKey={kind} items={Object.entries(kinds).map(([key, label]) => ({ key, label }))} onChange={next => { setKind(next as ContainerRecordKind); setOffset(0); }} />
    <CoreList<ContainerRecord> query={query} queryKey={key} rowKey={row => row.value.id} pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }} columns={[
      { title: "对象", key: "object", render: (_, row) => <DataTableText primary={row.kind === "container" || row.kind === "binding" ? `${row.value.registry} ${row.value.identifier}` : row.kind === "tracking" ? `${row.value.provider} · ${row.value.originalEventId}` : kinds[row.kind]} secondary={`修订 ${row.value.revision}`} /> },
      { title: "状态", key: "state", render: (_, row) => "state" in row.value ? states[row.value.state] : "已登记" }, { title: "更新时间", key: "time", render: (_, row) => at(row.value.updatedAt) },
      { title: "操作", key: "actions", render: (_, row) => <Button onClick={() => navigate("containers-detail", { enterpriseId, kind: row.kind, recordId: row.value.id })}>查看办理</Button> }
    ]} /></CorePage>;
}
export function containersPages(): CoreAdminContribution<ComponentType>["pages"] {
  return [
    { id: "containers", path: "/containers", title: "箱货与轨迹", menu: { order: 8 }, permissions: permit("handovers:read"), component: Home },
    { id: "containers-enterprise", path: "/containers/enterprises/:enterpriseId", title: "企业箱货", parent: "containers", permissions: permit("handovers:read"), component: EnterpriseContainers },
    { id: "containers-detail", path: "/containers/enterprises/:enterpriseId/records/:kind/:recordId", title: "箱货办理", parent: "containers", permissions: permit("handovers:read"), component: ContainerDetailPage },
    { id: "containers-edit", path: "/containers/enterprises/:enterpriseId/edit/:mode/:recordId", title: "登记箱与来源轨迹", parent: "containers", permissions: permit("handovers:manage"), component: ContainerEditorPage },
    { id: "containers-pack", path: "/containers/enterprises/:enterpriseId/pack", title: "办理装箱", parent: "containers", permissions: permit("handovers:manage"), component: PackingPage }
  ];
}
