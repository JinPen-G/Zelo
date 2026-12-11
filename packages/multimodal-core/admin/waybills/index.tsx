/** 运单与调度模块页贡献；企业选择、任务、趟次和运单共用公共宿主，不创建业务外壳。 */
import { useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import { AppliedListSearch, EnterprisePickerList, useMultimodalListState } from "../transport-resources/shared";
import { Alert, Button, CoreList, CorePage, DataTableText, ListSection, useCoreRequest } from "@rental-os/platform-admin/core";
import { DataTableStatus, ListFilterItem, Segmented, Select, Tabs } from "@rental-os/platform-admin/ui";
import { WaybillsPage, WaybillTasksPage, type WaybillRecord, type WaybillRecordKind, type WaybillTaskSchema } from "../../src/waybills/contracts";
import type { z } from "zod";
import { at, destination, modeLabels, options, permit, useWaybillsNavigation, waybillKinds, waybillStates } from "./shared";
import { WaybillEditorPage } from "./editor";
import { WaybillDetailPage } from "./detail";
import { TransportEventDraftsPage, TransportEventDraftEditorPage, TransportEventDraftDetailPage } from "./event-drafts";
import { RailwayRequestCreatePage, RailwayRequestDetailPage, RailwayRequestsPage } from "./railway-requests";

function WaybillsHome() {
  const { can, navigate } = useWaybillsNavigation();
  return <CorePage>{can("enterprise:read") ? <EnterprisePickerList actions={row => <Button type="text" size="small" onClick={() => navigate("waybills-enterprise", { enterpriseId: row.id })}>查看运输执行</Button>} /> : <Alert type="info" title="缺少企业目录读取权限" />}</CorePage>;
}
function TaskList({ enterpriseId }: { enterpriseId: string }) {
  const { request, queryKey } = useCoreRequest(), { navigate, can } = useWaybillsNavigation(), [side, setSide] = useState<"owner" | "supplier">("supplier"), [offset, setOffset] = useState(0), [limit, setLimit] = useState(20);
  const key = [...queryKey, "waybill-tasks", enterpriseId, side, offset, limit], query = useQuery({ queryKey: key, meta: { liveRefresh: false }, queryFn: async ({ signal }) => WaybillTasksPage.parse(await request(`/enterprises/${enterpriseId}/transport-tasks`, { signal, params: { side, offset, limit } })) });
  return <ListSection title="已接受的承运任务"><CoreList<z.infer<typeof WaybillTaskSchema>> query={query} queryKey={key} rowKey="commissionId"
    controls={<ListFilterItem label="任务来源"><Segmented value={side} options={[{ value: "supplier", label: "其他企业委托" }, { value: "owner", label: "本方组织执行" }]} onChange={next => { setSide(next as typeof side); setOffset(0); }} /></ListFilterItem>}
    pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }} columns={[{ title: "承运任务", key: "task", render: (_, value) => <DataTableText primary={value.segment.title} secondary={`${value.orderNumber} · 委托版本 ${value.commissionVersion}`} /> },
      { title: "方式", key: "mode", render: (_, value) => modeLabels[value.segment.mode] }, { title: "受托货物", key: "cargo", render: (_, value) => value.cargo.map(line => `${line.title} ${line.quantity} ${line.unit}`).join("、") },
      { title: "操作", key: "actions", render: (_, value) => <><Button disabled={!can("waybills:manage")} onClick={() => navigate("waybills-edit", { enterpriseId, kind: "waybill", recordId: "new", commissionId: value.commissionId })}>准备本段运单</Button>
        {value.segment.mode === "rail" && <Button disabled={!can("waybills:manage")} onClick={() => navigate("railway-request-from-commission", { enterpriseId, commissionId: value.commissionId })}>原铁路请车</Button>}</> }]} /></ListSection>;
}
function EnterpriseWaybills() {
  const { params, navigate } = useWaybillsNavigation(), { enterpriseId } = params, { request, queryKey } = useCoreRequest();
  const [filters, setFilters] = useMultimodalListState(queryKey, "transport-execution", { view: "waybill" as WaybillRecordKind | "tasks", offset: 0, limit: 20,
    search: "", mode: undefined as string | undefined, state: undefined as string | undefined });
  const { view, mode, state, search, offset, limit } = filters;
  const key = [...queryKey, "waybill-records", enterpriseId, filters], query = useQuery({ queryKey: key, meta: { liveRefresh: false }, enabled: view !== "tasks", queryFn: async ({ signal }) =>
    WaybillsPage.parse(await request(`/enterprises/${enterpriseId}/transport-execution`, { signal, params: { kind: view, mode, state, search: search || undefined, offset, limit } })) });
  return <CorePage title="运单与调度" actions={[
    { id: "back", kind: "navigate", label: "选择企业", slot: "navigation", to: destination("waybills") },
    { id: "event-drafts", kind: "navigate", label: "本人物流材料", to: destination("transport-event-drafts", { enterpriseId }) },
    { id: "railway-requests", kind: "navigate", label: "铁路请车", to: destination("railway-requests", { enterpriseId }) },
    { id: "trip", kind: "navigate", label: "新建趟次", permissions: permit("waybills:manage"), to: destination("waybills-edit", { enterpriseId, kind: "trip", recordId: "new", commissionId: "none" }) },
    { id: "document", kind: "navigate", label: "登记承运原单", permissions: permit("waybills:execute"), to: destination("waybills-edit", { enterpriseId, kind: "document", recordId: "new", commissionId: "none" }) }
  ]}><Tabs activeKey={view} items={Object.entries({ ...waybillKinds, tasks: "承运任务" }).map(([key, label]) => ({ key, label }))} onChange={next => setFilters({ ...filters, view: next as typeof view, state: undefined, offset: 0 })} />
    {view === "tasks" ? <TaskList enterpriseId={enterpriseId} /> : <CoreList<WaybillRecord> query={query} queryKey={key} rowKey={record => record.value.id}
      controls={<><AppliedListSearch key={view} label="按运单编号查询" value={search} placeholder="内部编号、主订单号或外部原单号"
        onApply={search => setFilters({ ...filters, search, offset: 0 })} />
        <ListFilterItem label="运输方式" active={Boolean(mode)}><Select value={mode} aria-label="运输方式" placeholder="全部方式" allowClear options={options(modeLabels)}
          onChange={mode => setFilters({ ...filters, mode, offset: 0 })} /></ListFilterItem>
        {view !== "document" && <ListFilterItem label="业务状态" active={Boolean(state)}><Select value={state} aria-label="业务状态" placeholder="全部状态" allowClear
          options={options(Object.fromEntries((view === "waybill" ? ["draft", "planned", "loaded", "departed", "arrived", "handover", "completed", "cancelled"]
            : view === "trip" ? ["draft", "scheduled", "departed", "arrived", "completed", "cancelled"]
            : view === "capacity" ? ["reserved", "occupied", "released"] : ["submitted", "offered", "accepted", "pending_external", "unknown", "confirmed", "rejected", "cancel_requested", "cancelled", "allocated"])
            .map(key => [key, waybillStates[key]]).filter(([, label]) => Boolean(label))))}
          onChange={state => setFilters({ ...filters, state, offset: 0 })} /></ListFilterItem>}
      </>}
      pagination={{ offset, limit, onChange: (next, size) => setFilters({ ...filters, offset: next, limit: size }) }} columns={[{ title: "运输对象", key: "record", render: (_, record) => <DataTableText primary={"number" in record.value ? record.value.number : record.kind === "booking" ? record.value.railwayRequest?.number ?? record.value.requestedSchedule?.code ?? "原申请" : waybillKinds[record.kind]} secondary={record.kind === "waybill" ? record.value.orderNumber : record.kind === "booking" ? record.value.contactName : `原修订 ${record.value.revision}`} /> },
        { title: "状态", key: "state", render: (_, record) => <DataTableStatus tone={record.value.state === "completed" || record.value.state === "confirmed" ? "success" : record.value.state === "rejected" ? "error" : "neutral"}>
          {waybillStates[record.value.state] ?? record.value.state}</DataTableStatus> }, { title: "更新时间", key: "time", render: (_, record) => at(record.value.updatedAt) },
        { title: "操作", key: "actions", render: (_, record) => <Button type="text" size="small" onClick={() => record.kind === "booking" && record.value.railwayRequest
          ? navigate("railway-request-detail", { enterpriseId, bookingId: record.value.id }) : navigate("waybills-detail", { enterpriseId, kind: record.kind, recordId: record.value.id })}>查看办理</Button> }]} />}
  </CorePage>;
}
export function waybillsPages(): CoreAdminContribution<ComponentType>["pages"] {
  return [
    { id: "waybills", path: "/waybills", title: "运单与调度", menu: { order: 7 }, permissions: permit("waybills:read"), component: WaybillsHome },
    { id: "waybills-enterprise", path: "/waybills/enterprises/:enterpriseId", title: "企业运输执行", parent: "waybills", permissions: permit("waybills:read"), component: EnterpriseWaybills },
    { id: "waybills-detail", path: "/waybills/enterprises/:enterpriseId/:kind/:recordId", title: "运输执行办理", parent: "waybills", permissions: permit("waybills:read"), component: WaybillDetailPage },
    { id: "waybills-edit", path: "/waybills/enterprises/:enterpriseId/edit/:kind/:recordId/:commissionId", title: "准备运输资料", parent: "waybills", permissions: permit("waybills:read"), component: WaybillEditorPage },
    { id: "waybills-from-receiving", path: "/waybills/enterprises/:enterpriseId/from-receiving/:receivingKind/:receivingId", title: "从原实收准备下段运单", parent: "waybills",
      permissions: [...permit("handovers:read"), ...permit("waybills:read"), ...permit("waybills:manage")], component: WaybillEditorPage },
    { id: "waybills-project-edit", path: "/waybills/enterprises/:enterpriseId/project-contract/:orderId/:planId/:segmentId/edit", title: "准备本合同运单", parent: "waybills", permissions: permit("waybills:read"), component: WaybillEditorPage },
    { id: "waybills-reverse-commission-edit", path: "/waybills/enterprises/:enterpriseId/reverse-plan/:reversePlanId/:segmentId/commissions/:commissionId/edit", title: "准备逆向受托运单", parent: "waybills", permissions: permit("waybills:read"), component: WaybillEditorPage },
    { id: "waybills-reverse-edit", path: "/waybills/enterprises/:enterpriseId/reverse-plan/:reversePlanId/:segmentId/edit", title: "准备逆向运单", parent: "waybills", permissions: permit("waybills:read"), component: WaybillEditorPage },
    { id: "railway-requests", path: "/waybills/enterprises/:enterpriseId/railway-requests", title: "铁路请车", parent: "waybills", permissions: permit("waybills:read"), component: RailwayRequestsPage },
    { id: "railway-document-create", path: "/waybills/enterprises/:enterpriseId/railway-requests/:bookingId/waybills/:waybillId/document", title: "登记本运单铁路货票", parent: "waybills",
      permissions: [...permit("waybills:read"), ...permit("waybills:execute")], component: WaybillEditorPage },
    { id: "railway-request-detail", path: "/waybills/enterprises/:enterpriseId/railway-requests/:bookingId", title: "原铁路请车办理", parent: "waybills", permissions: permit("waybills:read"), component: RailwayRequestDetailPage },
    { id: "railway-request-from-commission", path: "/waybills/enterprises/:enterpriseId/railway-requests/from-commission/:commissionId", title: "建立原铁路请车", parent: "waybills", permissions: permit("waybills:read"), component: RailwayRequestCreatePage },
    { id: "railway-request-from-contract", path: "/waybills/enterprises/:enterpriseId/railway-requests/from-contract/:orderId/:planId/:segmentId", title: "建立本合同铁路请车", parent: "waybills", permissions: permit("waybills:read"), component: RailwayRequestCreatePage },
    { id: "railway-request-from-reverse", path: "/waybills/enterprises/:enterpriseId/railway-requests/from-reverse/:reversePlanId/:segmentId", title: "建立原逆向铁路请车", parent: "waybills", permissions: permit("waybills:read"), component: RailwayRequestCreatePage },
    { id: "railway-request-from-reverse-commission", path: "/waybills/enterprises/:enterpriseId/railway-requests/from-reverse/:reversePlanId/:segmentId/:commissionId", title: "建立原逆向受托请车", parent: "waybills", permissions: permit("waybills:read"), component: RailwayRequestCreatePage },
    { id: "transport-event-drafts", path: "/waybills/enterprises/:enterpriseId/event-drafts", title: "本人物流材料", parent: "waybills", permissions: permit("waybills:read"), component: TransportEventDraftsPage },
    { id: "transport-event-draft-create", path: "/waybills/enterprises/:enterpriseId/event-drafts/create/:waybillId/:eventKind", title: "准备物流材料", parent: "waybills", permissions: permit("waybills:read"), component: TransportEventDraftEditorPage },
    { id: "transport-event-draft-edit", path: "/waybills/enterprises/:enterpriseId/event-drafts/:draftId/edit", title: "编辑物流材料", parent: "waybills", permissions: permit("waybills:read"), component: TransportEventDraftEditorPage },
    { id: "transport-event-draft-detail", path: "/waybills/enterprises/:enterpriseId/event-drafts/:draftId", title: "核对物流材料", parent: "waybills", permissions: permit("waybills:read"), component: TransportEventDraftDetailPage }
  ];
}
