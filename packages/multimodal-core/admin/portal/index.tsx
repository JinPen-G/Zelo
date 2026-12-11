/** 官网后台贡献；由公共Shell/Router登记，页面的数据和动作都调用MM04正式接口。 */
import { useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import { AppliedListSearch } from "../transport-resources/shared";
import { Button, CoreList, CorePage, DataTableText, Input, Select, useCoreRequest } from "@rental-os/platform-admin/core";
import { DatePicker, Tabs } from "@rental-os/platform-admin/ui";
import { PortalPage, type PortalRecord } from "../../src/portal/contracts";
import { destination, kinds, options, permit, recordTitle, states, usePortalNavigation } from "./shared";
import { PortalEditorPage } from "./editor";
import { PortalDetailPage, PortalCategoryPage } from "./records";
import { PortalSchedulesPage } from "./schedules";
function PortalHome() {
  const { can, navigate } = usePortalNavigation(), { request, queryKey } = useCoreRequest();
  const [kind, setKind] = useState("content"), [contentKind, setContentKind] = useState<string>(), [state, setState] = useState<string>();
  const [enterpriseId, setEnterpriseId] = useState(""), [search, setSearch] = useState(""), [categoryId, setCategoryId] = useState(""), [from, setFrom] = useState(""), [until, setUntil] = useState(""), [offset, setOffset] = useState(0), [limit, setLimit] = useState(20);
  const tabs = [{ key: "content", label: "内容与新闻" }, { key: "category", label: "统一分类" },
    ...(can("portal-moderation:manage") ? [{ key: "comment", label: "评论审核" }, { key: "report", label: "举报处理" }] : []),
    ...(can("portal-cooperation:manage") ? [{ key: "cooperation", label: "合作申请" }] : [])];
  const key = [...queryKey, "portal", kind, contentKind, state, enterpriseId, search, categoryId, from, until, offset, limit];
  const query = useQuery({ queryKey: key, queryFn: async ({ signal }) => PortalPage.parse(await request(`/portal/records/${kind}`, { signal,
    params: { offset, limit, search, state, contentKind: kind === "content" ? contentKind : undefined, enterpriseId: kind === "content" && enterpriseId ? enterpriseId : undefined,
      categoryId: kind === "content" && categoryId ? categoryId : undefined, from: kind === "content" && from ? new Date(from).toISOString() : undefined, until: kind === "content" && until ? new Date(until).toISOString() : undefined } })) });
  return <CorePage title="官网内容与合作" view={<Tabs activeKey={kind} onChange={value => { setKind(value); setOffset(0); setState(undefined); }} items={tabs} />}
    actions={[{ id: "new", kind: "navigate", label: kind === "category" ? "新增分类" : "新建内容", disabled: !["content", "category"].includes(kind),
      to: destination(kind === "category" ? "portal-category" : "portal-edit", { id: "new" }), emphasis: "primary" }]}>
    <CoreList<PortalRecord> query={query} queryKey={key} rowKey="id" pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }} controls={<>
      <AppliedListSearch label="搜索标题或企业" placeholder="标题、摘要或申请企业" value={search} onApply={value => { setSearch(value); setOffset(0); }} />
      {kind === "content" && <><Select aria-label="内容类型" value={contentKind} options={options(kinds)} allowClear placeholder="全部内容类型" onChange={value => { setContentKind(value); setOffset(0); }} />
        <Input aria-label="获权企业标识" value={enterpriseId} placeholder="按获权企业标识筛选" allowClear onChange={event => { setEnterpriseId(event.target.value); setOffset(0); }} />
        <Input aria-label="分类标识" value={categoryId} placeholder="按分类标识筛选" allowClear onChange={event => { setCategoryId(event.target.value); setOffset(0); }} />
        <DatePicker aria-label="发布开始时间" showTime value={from ? dayjs(from) : null} onChange={value => { setFrom(value?.toISOString() ?? ""); setOffset(0); }} /><DatePicker aria-label="发布截止时间" showTime value={until ? dayjs(until) : null} onChange={value => { setUntil(value?.toISOString() ?? ""); setOffset(0); }} /></>}
      <Select aria-label="办理状态" value={state} options={options(states)} allowClear placeholder="全部状态" onChange={value => { setState(value); setOffset(0); }} />
    </>} columns={[{ key: "name", title: "资料", render: (_, row) => <DataTableText primary={recordTitle(row)} secondary={`版本 ${row.revision}${row.kind === "content" ? ` · ${kinds[row.data.kind]}` : ""}`} /> },
      { key: "state", title: "状态", render: (_, row) => "state" in row ? states[row.state] : row.kind === "category" ? row.active ? "启用" : "停用" : "已保存" },
      { key: "time", title: "更新时间", render: (_, row) => new Date(row.updatedAt).toLocaleString() },
      { key: "actions", title: "操作", render: (_, row) => row.kind === "category"
        ? can("portal:manage") && <Button onClick={() => navigate("portal-category", { id: row.id })}>编辑分类</Button>
        : <Button onClick={() => navigate("portal-detail", { kind: row.kind, id: row.id })}>查看详情</Button> }]} />
  </CorePage>;
}
export function portalPages(): CoreAdminContribution<ComponentType>["pages"] {
  return [{ id: "portal", path: "/portal", title: "官网内容与合作", menu: { order: 4 }, permissions: permit("portal:read"), component: PortalHome },
    { id: "portal-edit", path: "/portal/edit/:id", title: "编辑官网内容", parent: "portal", permissions: permit("portal:read"), component: PortalEditorPage },
    { id: "portal-detail", path: "/portal/records/:kind/:id", title: "官网资料与办理", parent: "portal", permissions: permit("portal:read"), component: PortalDetailPage },
    { id: "portal-schedules", path: "/portal/content/:id/schedules", title: "定时发布", parent: "portal", permissions: permit("portal:read"), component: PortalSchedulesPage },
    { id: "portal-category", path: "/portal/categories/:id", title: "内容分类", parent: "portal", permissions: permit("portal:manage"), component: PortalCategoryPage }];
}
