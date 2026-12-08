/** 普通连接管理页贡献；中心负责原菜单、路由、权限和包资产注册。 */
import { useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import { Alert, Button, CoreList, CorePage, DataTableText, useCoreRequest } from "@rental-os/platform-admin/core";
import { ListFilterBar, ListFilterItem, Select } from "@rental-os/platform-admin/ui";
import { EnterprisePage, type Enterprise } from "@rental-os/multimodal-core/contracts";
import { Id } from "../../../src/enterprise-contracts";
import { CarrierConnectionPage, type CarrierConnection } from "../../../src/integrations/carriers/contracts";
import { CarrierDetailPage } from "./detail";
import { CarrierEditorPage } from "./editor";
import { CarrierMappingPage } from "./mapping";
import { connectionPath, destination, directions, options, permit, states, useCarrierNavigation } from "./shared";
function CarrierHomePage() { const { queryKey } = useCoreRequest(); return <Home key={JSON.stringify(queryKey)} />; }
function Home() {
  const { request, queryKey } = useCoreRequest(), { can, navigate } = useCarrierNavigation(), [offset, setOffset] = useState(0), [limit, setLimit] = useState(20);
  const key = [...queryKey, "carrier-enterprises", offset, limit], query = useQuery({ queryKey: key, enabled: can("enterprise:read"), queryFn: async ({ signal }) => EnterprisePage.parse(await request("/enterprise-pages", { signal, params: { offset, limit } })) });
  return <CorePage title="承运商连接" summary="按企业维护连接、逐领域主办权威和原对象映射。实际业务仍由原业务服务办理。">
    {can("enterprise:read") ? <CoreList<Enterprise> query={query} queryKey={key} rowKey="id" pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }} columns={[
      { title: "企业", render: (_, row) => <DataTableText primary={row.legalName} secondary={row.creditCode} /> },
      { title: "操作", render: (_, row) => <Button disabled={query.isFetching || Boolean(query.error)} onClick={() => navigate("carrier-enterprise", { enterpriseId: row.id })}>连接管理</Button> }
    ]} /> : <Alert type="info" title="当前没有企业目录读取权限" description="可沿已获权企业入口进入，仍须核当前企业范围。" />}
  </CorePage>;
}
function CarrierEnterprisePage() {
  const { params } = useCarrierNavigation(), { queryKey } = useCoreRequest(); return <Connections key={JSON.stringify([queryKey, params])} enterpriseId={Id.parse(params.enterpriseId)} />;
}
function Connections({ enterpriseId }: { enterpriseId: string }) {
  const { request, queryKey } = useCoreRequest(), { navigate } = useCarrierNavigation(), [offset, setOffset] = useState(0), [limit, setLimit] = useState(20), [state, setState] = useState<string>();
  const key = [...queryKey, "carrier-connections", enterpriseId, state, offset, limit], query = useQuery({ queryKey: key, queryFn: async ({ signal }) => CarrierConnectionPage.parse(await request(connectionPath(enterpriseId), { signal, params: { state, offset, limit } })) });
  return <CorePage title="企业承运商连接" actions={[
    { id: "back", kind: "navigate", label: "选择企业", slot: "navigation", to: destination("carrier-integrations") },
    { id: "standard-webhook", kind: "navigate", label: "标准Webhook核对", slot: "navigation", permissions: permit("carrier-integrations:read"), to: destination("carrier-standard-webhook-entry", { enterpriseId }) },
    { id: "new", kind: "navigate", label: "新建连接草稿", emphasis: "primary", permissions: permit("carrier-integrations:manage"), to: destination("carrier-edit", { enterpriseId, connectionId: "new" }) }
  ]} summary="启用前核当前服务身份、企业关系、静态目标和各业务能力。停用保留原操作及历史引用。">
    <CoreList<CarrierConnection> query={query} queryKey={key} rowKey="id" pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }} controls={<ListFilterBar><ListFilterItem label="状态"><Select aria-label="连接状态" value={state} allowClear options={options({ draft: states.draft, active: states.active, disabled: states.disabled })} onChange={next => { setState(next); setOffset(0); }} /></ListFilterItem></ListFilterBar>} columns={[
      { title: "连接", render: (_, row) => <DataTableText primary={row.name} secondary={`${row.provider} · ${row.environment === "test" ? "测试" : "正式"}`} /> },
      { title: "方向", render: (_, row) => directions[row.direction] }, { title: "状态", render: (_, row) => states[row.state] },
      { title: "版本", render: (_, row) => `连接 ${row.revision} · 映射 ${row.mappingVersion}` },
      { title: "操作", render: (_, row) => <Button disabled={query.isFetching || Boolean(query.error)} onClick={() => navigate("carrier-detail", { enterpriseId, connectionId: row.id })}>查看办理</Button> }
    ]} />
  </CorePage>;
}
export function carrierPages(): CoreAdminContribution<ComponentType>["pages"] {
  return [
    { id: "carrier-integrations", path: "/carrier-integrations", title: "承运商连接", permissions: permit("carrier-integrations:read"), component: CarrierHomePage },
    { id: "carrier-enterprise", path: "/carrier-integrations/enterprises/:enterpriseId", title: "企业承运商连接", parent: "carrier-integrations", permissions: permit("carrier-integrations:read"), component: CarrierEnterprisePage },
    { id: "carrier-detail", path: "/carrier-integrations/enterprises/:enterpriseId/:connectionId", title: "连接办理", parent: "carrier-integrations", permissions: permit("carrier-integrations:read"), component: CarrierDetailPage },
    { id: "carrier-edit", path: "/carrier-integrations/enterprises/:enterpriseId/edit/:connectionId", title: "连接草稿", parent: "carrier-integrations", permissions: permit("carrier-integrations:manage"), component: CarrierEditorPage },
    { id: "carrier-mapping", path: "/carrier-integrations/enterprises/:enterpriseId/:connectionId/mappings/:mappingId", title: "对象映射", parent: "carrier-integrations", permissions: permit("carrier-integrations:manage"), component: CarrierMappingPage }
  ];
}
