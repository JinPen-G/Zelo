/** 普通知识来源管理贡献，中心合入原Shell/Router；不另建认证、缓存或主题。 */
import { useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import { Button, CoreList, CorePage, DataTableText, Input, Select, useCoreRequest } from "@rental-os/platform-admin/core";
import { BindingPage, type KnowledgeBinding } from "../../src/knowledge-bindings/contracts";
import { destination, permit, projections, states, useBindingNavigation } from "./shared";
import { KnowledgeBindingEditorPage } from "./editor";
import { KnowledgeBindingDetailPage } from "./detail";
function KnowledgeBindingsPage() {
  const { request, queryKey } = useCoreRequest(), { navigate } = useBindingNavigation();
  const [categoryId, setCategoryId] = useState(""), [offset, setOffset] = useState(0), [limit, setLimit] = useState(20);
  const [projection, setProjection] = useState<string>(), [state, setState] = useState<string>();
  const key = [...queryKey, "knowledge-bindings", categoryId, projection, state, offset, limit];
  const query = useQuery({ queryKey: key, queryFn: async ({ signal }) => BindingPage.parse(await request("/knowledge-bindings", {
    signal, params: { offset, limit, categoryId: categoryId || undefined, projection, state } })) });
  return <CorePage title="知识来源" summary="登记已发布内容与知识文档的对应版本。" actions={[
    { id: "new", kind: "navigate", label: "登记来源", emphasis: "primary", to: destination("knowledge-binding-edit", { id: "new" }), permissions: permit("portal:manage") }
  ]}><CoreList<KnowledgeBinding> query={query} queryKey={key} rowKey="id" pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }} controls={<>
      <Input aria-label="分类编号" placeholder="分类编号" value={categoryId} allowClear onChange={event => { setCategoryId(event.target.value); setOffset(0); }} />
      <Select aria-label="知识用途" placeholder="全部用途" allowClear value={projection} options={Object.entries(projections).map(([value, label]) => ({ value, label }))} onChange={value => { setProjection(value); setOffset(0); }} />
      <Select aria-label="绑定状态" placeholder="全部状态" allowClear value={state} options={Object.entries(states).map(([value, label]) => ({ value, label }))} onChange={value => { setState(value); setOffset(0); }} />
    </>} columns={[
      { title: "知识文档", render: (_, row) => <DataTableText primary={row.document.documentId} secondary={`版本 ${row.document.documentVersion}`} /> },
      { title: "来源", render: (_, row) => <DataTableText primary={row.source.contentId} secondary={`发布版本 ${row.source.contentRevision}`} /> },
      { title: "用途", render: (_, row) => projections[row.projection] }, { title: "状态", render: (_, row) => states[row.state] },
      { title: "更新时间", dataIndex: "updatedAt" }, { title: "操作", render: (_, row) => <Button onClick={() => navigate("knowledge-binding-detail", { id: row.id })}>查看与办理</Button> }
    ]} /></CorePage>;
}
export function knowledgeBindingPages(): CoreAdminContribution<ComponentType>["pages"] {
  return [
    { id: "knowledge-bindings", path: "/knowledge-bindings", title: "知识来源", menu: { order: 5 }, permissions: permit("portal:manage"), component: KnowledgeBindingsPage },
    { id: "knowledge-binding-edit", path: "/knowledge-bindings/edit/:id", title: "登记知识来源", parent: "knowledge-bindings", permissions: permit("portal:manage"), component: KnowledgeBindingEditorPage },
    { id: "knowledge-binding-detail", path: "/knowledge-bindings/:id", title: "知识来源绑定", parent: "knowledge-bindings", permissions: permit("portal:manage"), component: KnowledgeBindingDetailPage }
  ];
}
