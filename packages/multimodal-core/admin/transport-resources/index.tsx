/** 模块级线路与运力入口；由原Core菜单注册，不引入外壳、私有客户端或主题。 */
import { useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import { Alert, Button, CoreList, CorePage, DataTableText, Input, Select, useCoreRequest } from "@rental-os/platform-admin/core";
import { Tabs } from "@rental-os/platform-admin/ui";
import { EnterprisePage, type Enterprise } from "@rental-os/multimodal-core/contracts";
import { TransportKind, TransportPage, type TransportRecord } from "../../src/transport-resources/contracts";
import { TransportEditorPage } from "./editor";
import { TransportDetailPage } from "./detail";
import { at, confirmationLabels, destination, kindLabels, modeLabels, options, permit, stateLabels, TransportStatus, useTransportNavigation } from "./shared";

function TransportHome() {
  const { request, queryKey } = useCoreRequest(), { can, navigate } = useTransportNavigation();
  const [offset, setOffset] = useState(0), [limit, setLimit] = useState(20), [search, setSearch] = useState("");
  const key = [...queryKey, "transport-enterprises", offset, limit, search];
  const query = useQuery({ queryKey: key, enabled: can("enterprise:read"), queryFn: async ({ signal }) =>
    EnterprisePage.parse(await request("/enterprise-pages", { params: { offset, limit, search }, signal })) });
  return <CorePage summary="公共节点与参考线路说明运输通道；企业服务、资源与班期按当前企业授权办理。" actions={[
    { id: "nodes", kind: "navigate", label: "公共节点", to: destination("transport-public", { kind: "node" }) },
    { id: "routes", kind: "navigate", label: "参考线路", to: destination("transport-public", { kind: "reference_route" }) },
    { id: "review", kind: "navigate", label: "公开服务审核", permissions: permit("transport-public:review"), to: destination("transport-review", { kind: "service_route" }) }
  ]}>
    {can("enterprise:read") ? <CoreList<Enterprise> query={query} queryKey={key} rowKey="id" pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }}
      controls={<Input aria-label="搜索获权企业" placeholder="企业名称或信用代码" allowClear value={search} onChange={event => { setSearch(event.target.value); setOffset(0); }} />}
      columns={[{ title: "企业", key: "name", render: (_, row) => <DataTableText primary={row.legalName} secondary={row.creditCode} /> },
        { title: "经营状态", key: "state", render: (_, row) => row.state === "active" ? "已开通" : row.state === "suspended" ? "停用新增业务" : "待完成开通" },
        { title: "操作", key: "actions", render: (_, row) => <Button onClick={() => navigate("transport-enterprise", { enterpriseId: row.id, kind: "service_route" })}>进入线路与运力</Button> }]} />
      : <Alert type="info" title="公共运输资料" description="可从页头查询公共节点和参考线路。企业目录需另有当前读取权限。" />}
  </CorePage>;
}
function TransportListPage({ scope }: { scope: "public" | "enterprise" | "review" }) {
  const { params, navigate } = useTransportNavigation(), parsed = TransportKind.safeParse(params.kind);
  const allowed = scope === "public" ? ["node", "reference_route"] : scope === "enterprise" ? ["service_route", "resource", "schedule"] : ["service_route", "schedule"];
  if (!parsed.success || !allowed.includes(parsed.data)) return <CorePage><Alert type="error" title="资料类型不可用" description="请返回线路与运力入口。" /></CorePage>;
  return <TransportList key={`${scope}:${params.enterpriseId}:${parsed.data}`} scope={scope} kind={parsed.data} navigate={navigate} />;
}
function TransportList({ scope, kind, navigate }: { scope: "public" | "enterprise" | "review"; kind: TransportKind; navigate: ReturnType<typeof useTransportNavigation>["navigate"] }) {
  const { params } = useTransportNavigation(), { request, queryKey } = useCoreRequest(), enterpriseId = scope === "enterprise" ? params.enterpriseId : undefined;
  const [offset, setOffset] = useState(0), [limit, setLimit] = useState(20), [search, setSearch] = useState(""), [state, setState] = useState<string | undefined>(scope === "review" ? "in_review" : undefined), [mode, setMode] = useState<string>(), [region, setRegion] = useState("");
  const [sort, setSort] = useState("updated_desc"), key = [...queryKey, "transport-list", scope, enterpriseId, kind, offset, limit, search, state, mode, region, sort];
  const query = useQuery({ queryKey: key, queryFn: async ({ signal }) => TransportPage.parse(await request("/transport-resource-pages",
    { params: { enterpriseId, kind, offset, limit, search, state, mode, region: kind === "node" ? region : undefined, sort }, signal })) });
  const kinds: TransportKind[] = scope === "public" ? ["node", "reference_route"] : scope === "enterprise" ? ["service_route", "resource", "schedule"] : ["service_route", "schedule"];
  return <CorePage title={scope === "review" ? `审核${kindLabels[kind]}` : kindLabels[kind]} summary={scope === "public" ? "公共通道资料不承诺运力、价格或履约。" : "申报能力、真实确认与当前占用分别核对。"}
    view={<Tabs activeKey={kind} onChange={next => navigate(scope === "public" ? "transport-public" : scope === "enterprise" ? "transport-enterprise" : "transport-review", { kind: next, ...(enterpriseId ? { enterpriseId } : {}) })}
      items={kinds.map(value => ({ key: value, label: kindLabels[value] }))} />}
    actions={[{ id: "back", kind: "navigate", label: "线路与运力", slot: "navigation", to: destination("transport") }, ...(scope !== "review" ? [{ id: "new", kind: "navigate" as const, label: `新增${kindLabels[kind]}`, emphasis: "primary" as const,
      permissions: permit(scope === "public" ? "transport-public:manage" : "transport:manage"), to: destination("transport-edit", { owner: enterpriseId ?? "public", kind, recordId: "new" }) }] : [])]}>
    <CoreList<TransportRecord> query={query} queryKey={key} rowKey="id" pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }}
      controls={<><Input value={search} aria-label="按名称搜索运输资料" placeholder="按名称搜索" allowClear onChange={event => { setSearch(event.target.value); setOffset(0); }} />
        <Select value={state} aria-label="资料状态" placeholder="全部状态" allowClear options={options(scope === "review" ? { in_review: stateLabels.in_review, published: stateLabels.published } : { draft: stateLabels.draft, in_review: stateLabels.in_review, published: stateLabels.published, withdrawn: stateLabels.withdrawn })} onChange={value => { setState(value); setOffset(0); }} />
        <Select value={mode} aria-label="运输方式" placeholder="全部方式" allowClear options={options(modeLabels)} onChange={value => { setMode(value); setOffset(0); }} />
        {kind === "node" && <Input value={region} aria-label="节点区域" placeholder="按区域筛选" allowClear onChange={event => { setRegion(event.target.value); setOffset(0); }} />}
        <Select value={sort} aria-label="排序" options={options({ updated_desc: "最近更新", title_asc: "名称顺序", ...(kind === "schedule" ? { departure_asc: "计划发运先后" } : {}) })} onChange={value => { setSort(value); setOffset(0); }} />
      </>}
      columns={[{ title: "资料", key: "title", render: (_, row) => <DataTableText primary={row.title} secondary={`版本 ${row.revision} · ${row.enterpriseId ? "企业发布" : "公共资料"}`} /> },
        { title: "状态", key: "state", render: (_, row) => <TransportStatus state={row.state} /> },
        { title: "来源及确认", key: "source", render: (_, row) => <DataTableText primary={row.source.provider} secondary={`${confirmationLabels[row.source.confirmation]} · 外部接口未接入`} /> },
        { title: "来源时间", key: "time", render: (_, row) => at(row.source.observedAt) },
        { title: "操作", key: "actions", render: (_, row) => <Button onClick={() => navigate("transport-detail", { recordId: row.id })}>查看资料</Button> }]} />
  </CorePage>;
}
export function transportResourcesPages(): CoreAdminContribution<ComponentType>["pages"] {
  return [
    { id: "transport", path: "/transport", title: "线路与运力", menu: { order: 2 }, permissions: permit("transport:read"), component: TransportHome },
    { id: "transport-public", path: "/transport/public/:kind", title: "公共运输资料", parent: "transport", permissions: permit("transport:read"), component: () => <TransportListPage scope="public" /> },
    { id: "transport-enterprise", path: "/transport/enterprises/:enterpriseId/:kind", title: "企业线路与运力", parent: "transport", permissions: permit("transport:read"), component: () => <TransportListPage scope="enterprise" /> },
    { id: "transport-review", path: "/transport/review/:kind", title: "公开信息审核", parent: "transport", permissions: [...permit("transport:read"), ...permit("transport-public:review")], component: () => <TransportListPage scope="review" /> },
    { id: "transport-detail", path: "/transport/records/:recordId", title: "运输资料", parent: "transport", permissions: permit("transport:read"), component: TransportDetailPage },
    { id: "transport-edit", path: "/transport/edit/:owner/:kind/:recordId", title: "编辑运输资料", parent: "transport", permissions: permit("transport:read"), component: TransportEditorPage }
  ];
}
