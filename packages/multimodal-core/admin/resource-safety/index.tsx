/** 资源安全模块贡献只注册到公共后台，公共与企业入口仍由服务器独立复权。 */
import { useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import { AppliedListSearch } from "../transport-resources/shared";
import { Alert, Button, CoreList, CorePage, DataTableText, Form, Input, ListSection, QueryState, Select, Table, UnsavedChangesGuard, useCoreForm, useCoreRequest } from "@rental-os/platform-admin/core";
import { RecordFacts } from "@rental-os/platform-admin/ui";
import { EnterprisePage, type Enterprise } from "@rental-os/multimodal-core/contracts";
import { SafetyGate, SafetyImpactLookup, SafetyKind, SafetyPage, SafetyReadinessQuery, type SafetyRecord } from "../../src/resource-safety/contracts";
import { TransportRecordSchema } from "../../src/transport-resources/contracts";
import { dateField } from "../transport-resources/fields";
import { SafetyReferenceSelect } from "./fields";
import { SafetyEditorPage } from "./editor";
import { SafetyDetailPage } from "./detail";
import { at, destination, options, permit, safetyKindLabels, safetyStateLabels, SafetyStatus, useSafetyNavigation } from "./shared";

function SafetyHome() {
  const { request, queryKey } = useCoreRequest(), { can, navigate } = useSafetyNavigation(), [offset, setOffset] = useState(0), [limit, setLimit] = useState(20), [search, setSearch] = useState("");
  const key = [...queryKey, "safety-enterprises", offset, limit, search], query = useQuery({ queryKey: key, enabled: can("enterprise:read"), queryFn: async ({ signal }) =>
    EnterprisePage.parse(await request("/enterprise-pages", { params: { offset, limit, search }, signal })) });
  return <CorePage summary="检查、缺陷维修、复核恢复与真实工作记录。计划结束不会自动解除安全限制。" actions={[
    { id: "public", kind: "navigate", label: "公共场站安全", permissions: permit("transport-public:manage"), to: destination("resource-safety-list", { owner: "public", kind: "standard" }) }
  ]}>{can("enterprise:read") ? <CoreList<Enterprise> query={query} queryKey={key} rowKey="id" pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }}
    controls={<Input value={search} aria-label="搜索企业安全范围" placeholder="按企业名称搜索" allowClear onChange={event => { setSearch(event.target.value); setOffset(0); }} />}
    columns={[{ title: "企业", key: "name", render: (_, row) => <DataTableText primary={row.legalName} secondary={row.creditCode} /> },
      { title: "操作", key: "actions", render: (_, row) => <Button onClick={() => navigate("resource-safety-list", { owner: row.id, kind: "plan" })}>进入安全维护</Button> }]} />
    : <Alert type="info" title="按当前授权进入安全范围" description="企业目录须具有当前企业读取权限；公共场站资料从页头入口办理。" />}</CorePage>;
}
function SafetyListPage() {
  const { params } = useSafetyNavigation(), kind = SafetyKind.safeParse(params.kind);
  if (!kind.success) return <CorePage><Alert type="error" title="安全资料类型不可用" description="请从安全维护入口选择。" /></CorePage>;
  return <SafetyList key={`${params.owner}:${kind.data}`} kind={kind.data} />;
}
function SafetyList({ kind }: { kind: SafetyKind }) {
  const { params, navigate } = useSafetyNavigation(), enterpriseId = params.owner === "public" ? undefined : params.owner, { request, queryKey } = useCoreRequest();
  const [offset, setOffset] = useState(0), [limit, setLimit] = useState(20), [search, setSearch] = useState(""), [state, setState] = useState<string>();
  const key = [...queryKey, "safety-list", enterpriseId, kind, offset, limit, search, state], query = useQuery({ queryKey: key, queryFn: async ({ signal }) =>
    SafetyPage.parse(await request("/resource-safety-pages", { params: { enterpriseId, kind, offset, limit, search, state }, signal })) });
  return <CorePage title={safetyKindLabels[kind]} actions={[{ id: "back", kind: "navigate", label: "选择安全范围", slot: "navigation", to: destination("resource-safety") },
    { id: "new", kind: "navigate", label: `新增${safetyKindLabels[kind]}`, permissions: permit("resource-safety:manage"), emphasis: "primary", to: destination("resource-safety-edit", { owner: params.owner, kind, recordId: "new" }) }]}>
    <CoreList<SafetyRecord> query={query} queryKey={key} rowKey="id" pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }}
      controls={<><Select aria-label="安全资料类型" value={kind} options={options(safetyKindLabels)} onChange={value => navigate("resource-safety-list", { owner: params.owner, kind: value })} />
        <AppliedListSearch label="搜索安全资料" placeholder="资料名称" value={search} onApply={value => { setSearch(value); setOffset(0); }} />
        <Select aria-label="安全资料状态" placeholder="全部状态" value={state} allowClear options={options(safetyStateLabels)} onChange={value => { setState(value); setOffset(0); }} /></>}
      columns={[{ title: "资料", key: "title", render: (_, row) => <DataTableText primary={row.title} secondary={`版本 ${row.revision}`} /> },
        { title: "状态", key: "state", render: (_, row) => <SafetyStatus state={row.state} /> }, { title: "来源", key: "source", render: (_, row) => row.source.provider },
        { title: "资料时间", key: "time", render: (_, row) => at(row.source.observedAt) }, { title: "操作", key: "actions", render: (_, row) => <Button onClick={() => navigate("resource-safety-detail", { recordId: row.id })}>查看事实与办理</Button> }]} />
  </CorePage>;
}
function SafetyGatePage() {
  const { params } = useSafetyNavigation(), { request, queryKey } = useCoreRequest(), [form] = Form.useForm<Record<string, unknown>>(), [result, setResult] = useState<SafetyGate>();
  const resource = useQuery({ queryKey: [...queryKey, "safety-resource", params.resourceId], queryFn: async ({ signal }) => TransportRecordSchema.parse(await request(`/transport-resources/${params.resourceId}`, { signal })) });
  const impacts = useQuery({ queryKey: [...queryKey, "safety-impacts", params.resourceId], queryFn: async ({ signal }) => SafetyImpactLookup.parse(await request(`/transport-resources/${params.resourceId}/safety-impacts`, { signal })) });
  const isDriver = resource.data?.data.kind === "resource" && resource.data.data.resourceType === "road_driver";
  const editor = useCoreForm({ form, permissions: permit("resource-safety:read"), disabled: !resource.data || Boolean(resource.error), onSave: async values => {
    const data = SafetyReadinessQuery.parse({ ...values, ...(values.driverPolicy ? {} : { driverPolicy: undefined }) });
    const gate = SafetyGate.parse(await request(`/transport-resources/${params.resourceId}/safety-check`, { method: "post", data })); setResult(gate); return gate;
  } });
  return <Form form={form} layout="vertical" {...editor.formProps} onValuesChange={(changed, values) => { editor.formProps.onValuesChange?.(changed, values); setResult(undefined); }}><UnsavedChangesGuard dirty={editor.dirty} busy={editor.busy} />
    <CorePage title="核对安全及运输影响" summary={resource.data?.title} actions={[{ id: "back", kind: "navigate", label: "安全维护", slot: "navigation", to: destination("resource-safety") },
      { id: "check", kind: "save", label: "核对拟用时间窗", intent: "review", form, onSave: editor.submit, permissions: permit("resource-safety:read"), disabled: !resource.data || Boolean(resource.error), emphasis: "primary" }]}>
      <QueryState loading={resource.isPending} error={resource.error} onRetry={() => resource.refetch({ throwOnError: true })}>{null}</QueryState>
      <ListSection title="拟用时间窗">{dateField(["from"], "拟用开始", editor.busy)}{dateField(["until"], "拟用结束", editor.busy)}
        {isDriver && <><Form.Item name="driverPolicy" label="适用司机工时规则"><SafetyReferenceSelect kind="driver_policy" enterpriseId={resource.data!.enterpriseId} disabled={editor.busy} /></Form.Item>
          <Form.Item name="activity" label="拟安排活动"><Select disabled={editor.busy} options={options({ driving: "驾驶", work: "其他工作" })} /></Form.Item></>}
      </ListSection>
      {Boolean(editor.error) && <Alert type="error" title="未取得安全核对结果" description="请核对时间窗、规则和当前权限后重新读取。" />}
      {result && <ListSection title="本次安全核对"><Alert type={result.state === "blocked" ? "error" : result.state === "needs_review" ? "warning" : "info"}
        title={{ blocked: "存在阻断，不能新调度", needs_review: "尚需核实，不能承诺可调度", eligible: "当前安全事实未发现阻断" }[result.state]}
        description={result.reasons.join("；") || "正式调度仍须在原事务重新核授权、资格、容量和当前安全状态。"} />
        <RecordFacts items={[{ key: "at", label: "核对时间", value: at(result.evaluatedAt) }, { key: "evidence", label: "采用原版本数", value: result.evidence.length }]} />
      </ListSection>}
      <QueryState loading={impacts.isPending} error={impacts.error} onRetry={() => impacts.refetch({ throwOnError: true })}>
        {impacts.data?.status === "not_connected" ? <Alert type="warning" title="原运输影响查询尚未接入" description="当前不能据此判断没有在途任务；原运单接口接通后读取实际受影响清单。" />
          : impacts.data?.status === "connected" ? <ListSection title="原运输任务影响"><Table rowKey="waybillId" dataSource={impacts.data.rows} pagination={false}
            columns={[{ title: "原运单", dataIndex: "reference" }, { title: "当前状态", dataIndex: "state" }, { title: "开始时间", key: "start", render: (_, row) => at(row.startsAt) }, { title: "结束时间", key: "end", render: (_, row) => at(row.endsAt) }]} /></ListSection> : null}
      </QueryState>
    </CorePage>
  </Form>;
}
export function resourceSafetyPages(): CoreAdminContribution<ComponentType>["pages"] {
  return [
    { id: "resource-safety", path: "/resource-safety", title: "资源安全维护", menu: { order: 3 }, permissions: permit("resource-safety:read"), component: SafetyHome },
    { id: "resource-safety-list", path: "/resource-safety/scope/:owner/:kind", title: "安全维护资料", parent: "resource-safety", permissions: permit("resource-safety:read"), component: SafetyListPage },
    { id: "resource-safety-edit", path: "/resource-safety/edit/:owner/:kind/:recordId", title: "编辑安全资料", parent: "resource-safety", permissions: permit("resource-safety:read"), component: SafetyEditorPage },
    { id: "resource-safety-detail", path: "/resource-safety/records/:recordId", title: "安全事实与办理", parent: "resource-safety", permissions: permit("resource-safety:read"), component: SafetyDetailPage },
    { id: "resource-safety-gate", path: "/resource-safety/resources/:resourceId", title: "安全限制与任务影响", parent: "resource-safety", permissions: [...permit("resource-safety:read"), ...permit("transport:read")], component: SafetyGatePage }
  ];
}
