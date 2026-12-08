/** 真正的服务端列表、共享视图和Core批量入口；选择不是权限，重新打开继续读取同一批次。 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { BusinessDescriptor, BusinessFilter, BusinessQuery, BusinessRecord, BusinessView } from "@rental-os/core-contracts/business-components";
import { Button, CoreList, CorePage, Input, Select, useCorePageHost } from "../core";
import { Alert, ActionButton, ListFilterItem, ListSection, Table } from "../components/ui";
import { Space } from "antd";
import { QueryState } from "../components/QueryState";
import { corePageKey, resolveCorePageLocation } from "@rental-os/core-contracts";
import { useBusinessRequest, useBusinessReferenceKey, saveBusinessDownload, isBusinessRejection } from "./client";
import { businessValueLabel } from "./BusinessFields";
import { BusinessQueryEditor } from "./BusinessQueryEditor";
import { businessBatchId, validBusinessBatch, useBusinessOperation, type BusinessOperationScope } from "./operation-reference";

export interface BusinessPageRoutes { list: string; create: string; detail: string; fields: string; transfer: string }
export function useBusinessNavigation() {
  const host = useCorePageHost();
  return (pageId: string, objectId?: string) => {
    const page = host.pages.get(corePageKey(host.page.coreId, pageId));
    if (!page || !host.canAccess(host.page.coreId, page.definition.permissions)) throw new Error("当前页面不可用");
    host.navigate(resolveCorePageLocation(host.pages, { coreId: host.page.coreId, pageId, ...(objectId ? { params: { itemId: objectId } } : {}) }));
  };
}
type View = BusinessView & { id: string; revision: number; own: boolean; status: "ready" | "repair_required" };
export function BusinessListPage({ objectType, routes }: { objectType: string; routes: BusinessPageRoutes }) {
  const { call, queryKey } = useBusinessRequest(objectType), navigate = useBusinessNavigation(), host = useCorePageHost();
  const [query, setQuery] = useState<BusinessQuery>({ offset: 0, limit: 20, sort: [] });
  const [draft, setDraft] = useState<BusinessFilter>(), [filterOpen, setFilterOpen] = useState(false), [name, setName] = useState("");
  const [sharing, setSharing] = useState<"personal" | "shared">("personal"), [selected, setSelected] = useState<BusinessRecord[]>([]);
  const [error, setError] = useState<unknown>(), [viewId, setViewId] = useState<string>();
  const batchStorage = useBusinessReferenceKey(objectType, "batch"), exportStorage = useBusinessReferenceKey(objectType, "export");
  const batchOperation = useBusinessOperation(batchStorage, validBusinessBatch), exportOperation = useBusinessOperation(exportStorage);
  const batchId = batchOperation.reference ? businessBatchId(batchOperation.reference) : undefined, exportId = exportOperation.reference;
  const [confirmedExport, setConfirmedExport] = useState<string>(), [format, setFormat] = useState<"csv" | "xlsx">("csv"), [showMentions, setShowMentions] = useState(false);
  const [unavailableExport, setUnavailableExport] = useState<{ id: string; reason: "expired" | "conflict" }>();
  const description = useQuery({ queryKey: [...queryKey, "describe"], queryFn: ({ signal }) => call<BusinessDescriptor>("describe", {}, signal) });
  const descriptor = description.data;
  const listKey = [...queryKey, "query", query];
  const rows = useQuery({ queryKey: listKey, enabled: Boolean(descriptor), queryFn: ({ signal }) => call<{ rows: BusinessRecord[]; total: number }>("query", query, signal) });
  const views = useQuery({ queryKey: [...queryKey, "views"], enabled: Boolean(descriptor), queryFn: ({ signal }) => call<View[]>("views", {}, signal) });
  const mentions = useQuery({ queryKey: [...queryKey, "mentions"], enabled: showMentions && Boolean(descriptor?.comments),
    queryFn: ({ signal }) => call<Array<{ id: string; objectId: string; text: string; updatedAt: string }>>("mentions", {}, signal) });
  const apply = (next: BusinessQuery) => { setQuery(next); setSelected([]); setError(undefined); };
  const actionPermissions = (code?: string) => code ? [{ resource: code.split(":")[1], action: code.split(":")[2] }] : [];
  const create = descriptor?.actions.find(action => action.kind === "create");
  const columns: import("../components/ui/Table").BusinessTableProps<BusinessRecord>["columns"] = (query.columns ?? descriptor?.defaultColumns ?? []).flatMap(id => {
    const field = descriptor?.fields.find(field => field.id === id);
    return field ? [{ key: id, title: field.label, render: (_: unknown, row: BusinessRecord) => businessValueLabel(field, row.values[id]) }] : [];
  });
  columns.push({ key: "actions", title: "操作", render: (_: unknown, row: BusinessRecord) => <Button onClick={() => navigate(routes.detail, row.id)}>查看详情</Button> });
  const downloadExport = async (scope: BusinessOperationScope, id: string) => {
    await scope.accept(id, () => {}); scope.assertCurrent();
    let download: { filename: string; content: string };
    try { download = await call("download-export", { id, format }); }
    catch (failure) {
      const response = (failure as { response?: { status?: number; data?: { code?: string } } })?.response, code = response?.data?.code;
      // 原下载先核本人导出存在；这两种409证明不能再交付，不代表下载成功，也不自动释放。
      if (response?.status === 409 && (code === "expired" || code === "conflict"))
        await scope.accept(id, () => setUnavailableExport({ id, reason: code }));
      throw failure;
    }
    await scope.accept(id, () => { saveBusinessDownload(download); setConfirmedExport(id); setUnavailableExport(undefined); });
  };
  const exportRows = () => exportOperation.run(async scope => {
    const operationId = crypto.randomUUID(); await scope.claim(operationId); scope.assertCurrent();
    let result: { id: string };
    try {
      result = await call("create-export", { operationId, query,
        ...(selected.length ? { selected: selected.map(row => row.id) } : {}) });
    } catch (failure) {
      // 只释放创建阶段的确定拒绝；后续下载失败不能证明导出未登记。
      if (isBusinessRejection(failure)) await scope.release(operationId);
      throw failure;
    }
    if (result.id !== operationId) throw new Error("原导出与请求不一致");
    await downloadExport(scope, operationId);
  });
  return <CorePage actions={create ? [{ id: "create", kind: "navigate", label: create.label, emphasis: "primary", permissions: actionPermissions(create.permission),
    to: { coreId: host.page.coreId, pageId: routes.create } }] : []}>
    <QueryState loading={description.isPending} error={description.error} onRetry={description.refetch}>
      {descriptor && <>
        {Boolean(error) && <Alert type="error" title={error instanceof Error ? error.message : "操作未完成，请核对当前状态"} />}
        {(batchOperation.unavailable || exportOperation.unavailable) && <Alert type="warning" title="原批次存储或安全锁尚不可用，暂不能提交" />}
        {[batchOperation.error, exportOperation.error].filter(Boolean).map((failure, index) => <Alert key={index} type="error" title={failure instanceof Error ? failure.message : "原操作未完成"} />)}
        {batchId && <Alert type="info" title="原批次引用，先读取原结果" description={batchId} action={<Button onClick={() => navigate(routes.transfer)}>查看并确认原批次</Button>} />}
        {exportId && <Alert type="info" title="原导出引用" description={unavailableExport?.id === exportId
          ? `${exportId}：${unavailableExport.reason === "expired" ? "原导出已到期" : "字段版本已变化"}，不能再交付。可结束本机引用，服务端记录仍保留。` : exportId} action={<Space wrap>
          <ActionButton label="读取并下载原导出" intent="download" disabled={exportOperation.busy}
            onAction={() => exportOperation.run(scope => downloadExport(scope, exportId))} />
          <ActionButton label="结束此导出" disabled={exportOperation.busy || confirmedExport !== exportId && unavailableExport?.id !== exportId} onAction={() => exportOperation.run(async scope => {
            if (confirmedExport !== exportId && unavailableExport?.id !== exportId) throw new Error("请先核对原导出结果");
            await scope.release(exportId, () => { setConfirmedExport(undefined); setUnavailableExport(undefined); });
          })} /></Space>} />}
        <Space wrap><Select aria-label="已保存视图" placeholder="选择个人或共享视图" value={viewId} allowClear
          options={views.data?.map(view => ({ value: view.id, label: `${view.name}${view.status === "repair_required" ? "（需要修复）" : ""}` }))}
          onChange={id => { const view = views.data?.find(view => view.id === id); setViewId(id);
            if (view?.status === "repair_required") { setError(new Error("视图中的字段已不可用，请重新选择列和条件后保存")); return; }
            if (view) { apply({ ...view.query, offset: 0, limit: query.limit }); setDraft(view.query.filter); setName(view.name); setSharing(view.visibility); } }} />
          <Input aria-label="视图名称" placeholder="视图名称" value={name} maxLength={80} onChange={event => setName(event.target.value)} />
          <Select aria-label="视图可见范围" value={sharing} options={[{ value: "personal", label: "仅自己" }, ...(descriptor.permissions.share ? [{ value: "shared", label: "租户共享" }] : [])]}
            onChange={setSharing} />
          <ActionButton label="保存视图" onAction={async () => { const current = views.data?.find(view => view.id === viewId && view.own);
            await call("save-view", { id: current?.id ?? crypto.randomUUID(), expectedRevision: current?.revision ?? 0,
              view: { name, visibility: sharing, query: { columns: query.columns, filter: query.filter, sort: query.sort } } }); await views.refetch(); }} />
        </Space>
        {filterOpen && <><BusinessQueryEditor fields={descriptor.fields} value={draft} onChange={setDraft} />
          <Button onClick={() => apply({ ...query, offset: 0, filter: draft })}>应用筛选</Button></>}
        <CoreList<BusinessRecord> query={rows} queryKey={listKey} rowKey="id" columns={columns}
          pagination={{ offset: query.offset, limit: query.limit, onChange: (offset, limit) => apply({ ...query, offset, limit }) }}
          rowSelection={{ selectedRowKeys: selected.map(row => row.id), onChange: (_keys, records) => setSelected(records), preserveSelectedRowKeys: false }}
          controls={<><Button onClick={() => setFilterOpen(!filterOpen)}>组合筛选</Button>
            {query.filter && <Button onClick={() => { setDraft(undefined); apply({ ...query, offset: 0, filter: undefined }); }}>清除筛选</Button>}
            <Select aria-label="显示列与顺序" mode="multiple" value={query.columns ?? descriptor.defaultColumns}
              options={descriptor.fields.map(field => ({ value: field.id, label: field.label }))}
              onChange={columns => { if (columns.length) apply({ ...query, columns }); }} />
            <Select aria-label="服务端排序字段" allowClear placeholder="排序字段" value={query.sort[0]?.field}
              options={descriptor.fields.filter(field => field.sortable).map(field => ({ value: field.id, label: field.label }))}
              onChange={field => apply({ ...query, offset: 0, sort: field ? [{ field, direction: query.sort[0]?.direction ?? "asc" }] : [] })} />
            {query.sort.length > 0 && <Select aria-label="排序方向" value={query.sort[0].direction} options={[{ value: "asc", label: "升序" }, { value: "desc", label: "降序" }]}
              onChange={direction => apply({ ...query, offset: 0, sort: [{ ...query.sort[0], direction }] })} />}
            {descriptor.permissions.transfer && <><Select aria-label="导出格式" value={format} options={[{ value: "csv", label: "CSV" }, { value: "xlsx", label: "XLSX" }]} onChange={setFormat} />
              <ListFilterItem kind="action"><ActionButton intent="download" label={selected.length ? "导出所选" : "导出"} disabled={exportOperation.blocked} onAction={exportRows} /></ListFilterItem>
              <Button onClick={() => navigate(routes.transfer)}>导入与批次</Button></>}
            {descriptor.comments && <Button onClick={() => setShowMentions(!showMentions)}>我的提及</Button>}
            {descriptor.permissions.configure && <Button onClick={() => navigate(routes.fields)}>扩展字段</Button>}
            {selected.length > 0 && descriptor.actions.filter(action => action.bulk).map(action => <ListFilterItem key={action.id} kind="action"><ActionButton label={`预览${action.label}`}
              disabled={batchOperation.blocked || selected.length > action.limit || rows.isFetching} onAction={() => batchOperation.run(async scope => {
                const operationId = crypto.randomUUID(); await scope.claim(operationId); scope.assertCurrent();
                try {
                  await call("preview-bulk", { operationId, actionId: action.id, targets: selected.map(row => ({ id: row.id, revision: row.revision })),
                    values: {}, definitionRevision: descriptor.definitionRevision });
                } catch (failure) {
                  if (isBusinessRejection(failure)) await scope.release(operationId);
                  throw failure;
                }
                await scope.accept(operationId, () => navigate(routes.transfer));
              })} /></ListFilterItem>)}
          </>} />
        {showMentions && <ListSection title="我的提及"><QueryState loading={mentions.isPending} error={mentions.error} onRetry={mentions.refetch}>
          <Table rowKey="id" dataSource={mentions.data} pagination={false} columns={[{ title: "当前评论", dataIndex: "text" },
            { title: "时间", dataIndex: "updatedAt" }, { title: "操作", render: (_, row) => <Button onClick={() => navigate(routes.detail, row.objectId)}>打开记录</Button> }]} />
        </QueryState></ListSection>}
      </>}
    </QueryState>
  </CorePage>;
}
