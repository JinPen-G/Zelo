/** 交接和场站普通后台页贡献。中心注册公共路由/菜单；经营字段仅供operator，不参与客户展示。 */
import { useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import { EnterprisePickerList } from "../transport-resources/shared";
import { Alert, Button, CoreList, CorePage, DataTableText, useCoreRequest } from "@rental-os/platform-admin/core";
import { ListFilterItem, SearchField, Select, Tabs } from "@rental-os/platform-admin/ui";
import { Id } from "../../src/enterprise-contracts";
import { HandoverSchema, PickupHandoverSchema, QualitySchema, HandoversPage, HandoversQuery, type HandoverRecord, type HandoverRecordKind } from "../../src/handovers/contracts";
import { StationSchema, StationStaySchema, StationTaskSchema } from "../../src/handovers/station-contracts";
import { HandoverDetailPage } from "./detail";
import { HandoverEditorPage } from "./editor";
import { DirectTransferLoadPage, DirectTransferSourcePage } from "./direct-transfer";
import { PickupHandoverSuccessorsPage } from "./pickup-successors";
import { at, destination, kinds, permit, recordTitle, states, useHandoverNavigation } from "./shared";
import { executionLabel } from "./project-selection";

const kindStates = { pickup_handover: PickupHandoverSchema.shape.state.options, handover: HandoverSchema.shape.state.options, quality: QualitySchema.shape.state.options, station: StationSchema.shape.state.options,
  stay: StationStaySchema.shape.state.options, task: StationTaskSchema.shape.state.options };
type Filters = { orderId: string; waybillId: string; stationId: string };
const emptyFilters: Filters = { orderId: "", waybillId: "", stationId: "" };

function HandoversHomePage() {
  const { can, navigate } = useHandoverNavigation();
  return <CorePage>{can("enterprise:read") ? <EnterprisePickerList actions={row => <Button type="text" size="small" onClick={() => navigate("handovers-enterprise", { enterpriseId: row.id })}>查看交接与场站</Button>} /> : <Alert type="info" title="缺少企业目录读取权限" />}</CorePage>;
}
function EnterpriseHandoversPage() {
  const { params } = useHandoverNavigation(), { queryKey } = useCoreRequest();
  return <EnterpriseHandovers key={JSON.stringify([queryKey, params])} enterpriseId={Id.parse(params.enterpriseId)} />;
}
function EnterpriseHandovers({ enterpriseId }: { enterpriseId: string }) {
  const { request, queryKey } = useCoreRequest(), { navigate } = useHandoverNavigation(), [kind, setKind] = useState<HandoverRecordKind>("handover");
  const [offset, setOffset] = useState(0), [limit, setLimit] = useState(20), [state, setState] = useState<string>();
  const [input, setInput] = useState(emptyFilters), [filters, setFilters] = useState(emptyFilters), [filterError, setFilterError] = useState<string>();
  const key = [...queryKey, "handover-records", enterpriseId, kind, state, filters, offset, limit];
  const query = useQuery({ queryKey: key, meta: { liveRefresh: false }, queryFn: async ({ signal }) => HandoversPage.parse(await request(`/enterprises/${enterpriseId}/handovers`, { signal,
    params: { kind, state, orderId: filters.orderId || undefined, waybillId: filters.waybillId || undefined, stationId: filters.stationId || undefined, offset, limit } })) });
  const applyFilters = () => {
    const next = { orderId: input.orderId.trim(), waybillId: input.waybillId.trim(), stationId: input.stationId.trim() };
    const parsed = HandoversQuery.safeParse({ kind, orderId: next.orderId || undefined, waybillId: next.waybillId || undefined, stationId: next.stationId || undefined, offset: 0, limit });
    if (!parsed.success) { setFilterError("请填写有效的原订单、运单或场站标识；没有筛选条件可留空。"); return; }
    setFilterError(undefined); setFilters(next); setOffset(0);
  };
  return <CorePage title="交接与场站" actions={[
    { id: "back", kind: "navigate", label: "选择企业", slot: "navigation", to: destination("handovers") },
    { id: "new", kind: "navigate", label: `准备${kinds[kind]}`, emphasis: "primary", permissions: permit(kind === "quality" ? "handovers:inspect" : "handovers:manage"), to: destination("handovers-edit", { enterpriseId, kind, recordId: "new" }) }
  ]}>
    <Tabs activeKey={kind} items={Object.entries(kinds).map(([key, label]) => ({ key, label }))} onChange={next => { setKind(next as HandoverRecordKind); setState(undefined); setOffset(0); setInput(emptyFilters); setFilters(emptyFilters); setFilterError(undefined); }} />
    {filterError && <Alert type="warning" title={filterError} />}
    <CoreList<HandoverRecord> query={query} queryKey={key} rowKey={record => `${record.kind}:${record.value.id}`} pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }}
      controls={<>
        <ListFilterItem label="状态"><Select aria-label="状态筛选" value={state} allowClear options={kindStates[kind].map(value => ({ value, label: states[value] }))} onChange={next => { setState(next); setOffset(0); }} /></ListFilterItem>
        {(["orderId", "waybillId", "stationId"] as const).filter(name => kind !== "station" && (name !== "waybillId" || kind === "handover" || kind === "stay") && (name !== "stationId" || kind === "stay" || kind === "task")).map(name =>
          <ListFilterItem key={name} label={{ orderId: "原订单", waybillId: "原运单", stationId: "原场站" }[name]} width="search"><SearchField label={{ orderId: "按原订单筛选", waybillId: "按原运单筛选", stationId: "按原场站筛选" }[name]} value={input[name]} placeholder="填写原业务编号" onValueChange={value => setInput({ ...input, [name]: value })} onSearch={applyFilters} /></ListFilterItem>)}
        {kind !== "station" && <><Button onClick={applyFilters}>查询</Button><Button onClick={() => { setInput(emptyFilters); setFilters(emptyFilters); setState(undefined); setOffset(0); setFilterError(undefined); }}>清除筛选</Button></>}
      </>} columns={[
        { title: "业务对象", key: "record", render: (_, record) => <DataTableText primary={recordTitle(record)} secondary={record.value.id} /> },
        { title: "状态", key: "state", render: (_, record) => states[record.value.state] },
        { title: "原订单", key: "order", render: (_, record) => record.value.orderId ?? "场站经营配置" },
        { title: "项目接收执行", key: "project", render: (_, record) => {
          const transfer = "projectTransfer" in record.value ? record.value.projectTransfer : undefined;
          return transfer ? <DataTableText primary={transfer.receiver.projectId} secondary={`合同 ${transfer.receiver.orderId} · 计划版本 ${transfer.receiver.planVersion} · ${executionLabel(transfer.receiver)}`} /> : "无项目交接关联";
        } },
        { title: "当前企业关系", key: "role", render: (_, record) => [record.value.enterpriseId === enterpriseId ? "原合同企业" : "", record.value.operatorEnterpriseId === enterpriseId ? record.kind === "handover" ? "交出方" : "原办理方" : "", (record.kind === "handover" || record.kind === "pickup_handover") && record.value.receiverEnterpriseId === enterpriseId ? "接收方" : ""].filter(Boolean).join("、") },
        { title: "更新", key: "revision", render: (_, record) => <DataTableText primary={`版本 ${record.value.revision}`} secondary={at(record.value.updatedAt)} /> },
        { title: "操作", key: "actions", render: (_, record) => <Button disabled={query.isFetching || Boolean(query.error)} onClick={() => navigate("handovers-detail", { enterpriseId, kind: record.kind, recordId: record.value.id })}>查看办理</Button> }
      ]} />
  </CorePage>;
}
export function handoverPages(): CoreAdminContribution<ComponentType>["pages"] {
  return [
    { id: "handovers", path: "/handovers", title: "交接与场站", permissions: permit("handovers:read"), component: HandoversHomePage },
    { id: "handovers-enterprise", path: "/handovers/enterprises/:enterpriseId", title: "企业交接与场站", parent: "handovers", permissions: permit("handovers:read"), component: EnterpriseHandoversPage },
    { id: "direct-transfer-source", path: "/handovers/enterprises/:enterpriseId/direct-source/:recordId", title: "直接过驳交出", parent: "handovers",
      permissions: [...permit("handovers:read"), ...permit("handovers:manage")], component: DirectTransferSourcePage },
    { id: "direct-transfer-source-edit", path: "/handovers/enterprises/:enterpriseId/direct-source/:recordId/:handoverId", title: "修改过驳交出", parent: "handovers",
      permissions: [...permit("handovers:read"), ...permit("handovers:manage")], component: DirectTransferSourcePage },
    { id: "direct-transfer-load", path: "/handovers/enterprises/:enterpriseId/direct-load/:recordId", title: "直接过驳实收与装载", parent: "handovers",
      permissions: [...permit("handovers:read"), ...permit("handovers:confirm"), ...permit("waybills:read"), ...permit("waybills:manage"), ...permit("waybills:execute")], component: DirectTransferLoadPage },
    { id: "handovers-pickup-successors", path: "/handovers/enterprises/:enterpriseId/pickup-successors/:sourceId", title: "本方保管货物后继交出", parent: "handovers", permissions: permit("handovers:read"), component: PickupHandoverSuccessorsPage },
    { id: "handovers-detail", path: "/handovers/enterprises/:enterpriseId/:kind/:recordId", title: "交接与场站办理", parent: "handovers", permissions: permit("handovers:read"), component: HandoverDetailPage },
    { id: "handovers-edit", path: "/handovers/enterprises/:enterpriseId/edit/:kind/:recordId", title: "准备交接与场站资料", parent: "handovers", permissions: permit("handovers:read"), component: HandoverEditorPage },
    { id: "handovers-prepare", path: "/handovers/enterprises/:enterpriseId/prepare/:kind/:sourceId", title: "沿原资料准备草稿", parent: "handovers", permissions: permit("handovers:read"), component: HandoverEditorPage }
  ];
}
