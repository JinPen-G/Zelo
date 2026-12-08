/** 同一持久批次的文件选择、映射、预览、明确确认和原结果恢复；不在浏览器直接写业务行。 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BUSINESS_LIMITS, type BusinessDescriptor, type BusinessRowOutcome } from "@rental-os/core-contracts/business-components";
import { CorePage, useCorePageHost } from "../core";
import { ActionButton, Alert, Button, FileUpload, Input, ListSection, Select, Table, type FileUploadItem } from "../components/ui";
import { Space } from "antd";
import { saveBusinessDownload, useBusinessRequest, useBusinessReferenceKey, isBusinessRejection } from "./client";
import type { BusinessPageRoutes } from "./BusinessListPage";
import { businessBatchId, validBusinessBatch, useBusinessOperation, type BusinessOperationScope } from "./operation-reference";

interface Batch { id: string; revision: number; state: string; digest: string; expiresAt: string; rows: BusinessRowOutcome[] }
const batchLabel: Record<string, string> = { preview: "待确认", running: "执行中", complete: "已结束", cancelled: "已取消" };
const rowLabel: Record<BusinessRowOutcome["status"], string> = { pending: "待执行", submitting: "提交中", succeeded: "成功",
  skipped: "已跳过", refused: "已拒绝", failed: "失败", unknown: "待核对", cancelled: "已取消" };
export function BusinessTransferPage({ objectType, routes }: { objectType: string; routes: BusinessPageRoutes }) {
  const host = useCorePageHost(), { call, queryKey } = useBusinessRequest(objectType), [files, setFiles] = useState<FileUploadItem[]>([]);
  const file = files[0]?.error ? undefined : files[0]?.file;
  const [mapping, setMapping] = useState<Array<{ source: string; target: string }>>([]), [observed, setBatch] = useState<{ reference: string; batch: Batch }>(), [lookupId, setId] = useState("");
  const [error, setError] = useState<unknown>(), [uncertain, setUnknown] = useState(false);
  const storageKey = useBusinessReferenceKey(objectType, "batch");
  const operation = useBusinessOperation(storageKey, validBusinessBatch), batch = observed?.reference === operation.reference ? observed?.batch : undefined;
  const id = operation.reference ? businessBatchId(operation.reference) : lookupId;
  const unknown = operation.unavailable || Boolean(operation.reference && (uncertain || !batch));
  const description = useQuery({ queryKey: [...queryKey, "describe"], queryFn: ({ signal }) => call<BusinessDescriptor>("describe", {}, signal) });
  const descriptor = description.data;
  const recent = useQuery({ queryKey: [...queryKey, "batches"], queryFn: ({ signal }) => call<Array<{ id: string; state: string }>>("batches", {}, signal) });
  const accept = async (scope: BusinessOperationScope, expected: string, result: Batch) => {
    if (result.id !== businessBatchId(expected)) throw new Error("原批次与请求不一致");
    await scope.accept(expected, () => { setBatch({ reference: expected, batch: result }); setId(result.id); setUnknown(false); setError(undefined); });
  };
  const read = () => operation.run(async scope => {
    const existing = operation.reference, reference = existing ?? JSON.stringify({ id, attempt: crypto.randomUUID() });
    // claim在锁内证明本次从空引用登记；唯一attempt区分另一标签随后查询的同一个批次ID。
    if (existing) await scope.accept(existing, () => {}); else await scope.claim(reference);
    scope.assertCurrent();
    let result: Batch;
    try { result = await call<Batch>("read-batch", { id: businessBatchId(reference) }); }
    catch (failure) {
      const response = (failure as { response?: { status?: number; data?: { code?: string } } })?.response;
      if (!existing && response?.status === 404 && response.data?.code === "not_found")
        await scope.release(reference, () => { setBatch(undefined); setUnknown(false); });
      throw failure;
    }
    await accept(scope, reference, result);
  });
  const run = (expected: string, work: () => Promise<Batch>) => operation.run(async scope => {
    // 本机attempt只让其他标签丢弃旧批次观察；服务端仍接收原批次及原行操作键。
    if (!observed || observed.batch.id !== expected) throw new Error("请先读取原批次");
    const reference = JSON.stringify({ id: expected, attempt: crypto.randomUUID() });
    await scope.replace(observed.reference, reference); scope.assertCurrent(); setUnknown(true);
    await accept(scope, reference, await work());
  });
  const preview = () => operation.run(async scope => {
    if (!file || !descriptor) throw new Error("请选择文件或先核对原批次");
    if (file.size > BUSINESS_LIMITS.importBytes || !/\.(csv|xlsx)$/i.test(file.name)) throw new Error("只接受2MiB以内的CSV/XLSX");
    const bytes = new Uint8Array(await file.arrayBuffer()); let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
    const action = descriptor.actions.find(action => action.kind === "create"); if (!action) throw new Error("当前没有可导入新增动作");
    const operationId = crypto.randomUUID(); await scope.claim(operationId); scope.assertCurrent(); setUnknown(true);
    let result: Batch;
    try { result = await call<Batch>("preview-import", { operationId, actionId: action.id, filename: file.name,
      format: file.name.toLowerCase().endsWith(".xlsx") ? "xlsx" : "csv", content: btoa(binary), mapping: Object.fromEntries(mapping.map(row => [row.source, row.target])),
      duplicates: "skip", definitionRevision: descriptor.definitionRevision }); }
    catch (error) { if (isBusinessRejection(error)) await scope.release(operationId, () => setUnknown(false)); throw error; }
    await accept(scope, operationId, result);
  });
  return <CorePage actions={[{ id: "back", kind: "navigate", label: "返回列表", to: { coreId: host.page.coreId, pageId: routes.list } }]}>
    {Boolean(error || description.error) && <Alert type="error" title={error instanceof Error ? error.message : "资料读取或执行失败"} />}
    {operation.unavailable && <Alert type="warning" title="原批次存储或安全锁尚不可用，暂不能提交" />}
    {Boolean(operation.error) && <Alert type="error" title={operation.error instanceof Error ? operation.error.message : "原批次未完成"} />}
    <ListSection title="导入记录">
      <Space wrap><ActionButton label="CSV模板" intent="download" onAction={async () => saveBusinessDownload(await call("import-template", { format: "csv" }))} />
        <ActionButton label="XLSX模板" intent="download" onAction={async () => saveBusinessDownload(await call("import-template", { format: "xlsx" }))} /></Space>
      <p>最多500行、2MiB；只新增，重复记录跳过。预览不写入记录。</p>
      <FileUpload accept=".csv,.xlsx" label="选择导入文件" description="CSV或XLSX，最多2MiB。选择后先预览并确认。" multiple={false}
        maxSize={BUSINESS_LIMITS.importBytes} value={files} disabled={operation.blocked} onChange={files => {
        setFiles(files);
        setMapping(descriptor?.fields.filter(field => descriptor.writableFields.includes(field.id)).map(field => ({ source: field.id, target: field.id })) ?? []);
      }} />
      {mapping.map((row, index) => <Space key={index} wrap><Input aria-label={`第${index + 1}列文件表头`} value={row.source} disabled={Boolean(batch) || unknown}
        onChange={event => setMapping(mapping.map((item, at) => at === index ? { ...item, source: event.target.value } : item))} />
        <Select aria-label={`第${index + 1}列目标字段`} value={row.target} disabled={Boolean(batch) || unknown}
          options={descriptor?.fields.filter(field => descriptor.writableFields.includes(field.id)).map(field => ({ value: field.id, label: field.label }))}
          onChange={target => setMapping(mapping.map((item, at) => at === index ? { ...item, target } : item))} />
        <Button disabled={Boolean(batch) || unknown} onClick={() => setMapping(mapping.filter((_item, at) => at !== index))}>移除此映射</Button></Space>)}
      <ActionButton label="预览映射结果" intent="review" disabled={!file || operation.blocked} onAction={preview} />
    </ListSection>
    <ListSection title="原批次与结果"><Space wrap><Input aria-label="原批次编号" value={id} disabled={operation.blocked} onChange={event => setId(event.target.value)} />
      <Select aria-label="最近本人批次" placeholder="选择原批次" disabled={operation.blocked} options={recent.data?.map(batch => ({ value: batch.id, label: `${batch.id} · ${batchLabel[batch.state] ?? batch.state}` }))}
        onChange={setId} />
      <ActionButton label="读取原批次" intent="review" disabled={!id || operation.busy || operation.unavailable} onAction={read} /></Space>
      {unknown && <Alert type="warning" title="原结果待核对" description="保留原批次编号。读取恢复不会重发已提交或结果未知的行。" />}
      {batch && <><p>批次 {batch.id} · {batchLabel[batch.state] ?? batch.state} · 有效期 {new Date(batch.expiresAt).toLocaleString()}</p>
        <Table<BusinessRowOutcome & { values?: Record<string, unknown> }> rowKey="operationId" dataSource={batch.rows} pagination={{ pageSize: 20 }}
          columns={[{ title: "行", dataIndex: "row" }, { title: "结果", render: (_, row) => rowLabel[row.status] }, { title: "原因", dataIndex: "message" },
            { title: "映射预览", render: (_, row) => row.values ? Object.entries(row.values).map(([id, value]) => `${descriptor?.fields.find(field => field.id === id)?.label ?? id}: ${String(value ?? "")}`).join("；") : "—" },
            { title: "原操作", dataIndex: "operationId" }]} />
        <Space wrap>{batch.state === "preview" && <ActionButton label="确认并执行" intent="confirm" disabled={unknown || operation.busy}
          onAction={() => run(batch.id, () => call("confirm-batch", { operationId: batch.id, revision: batch.revision, digest: batch.digest }))} />}
          {batch.state === "running" && <ActionButton label="继续未执行项" disabled={unknown || operation.busy || batch.rows.some(row => ["unknown", "submitting"].includes(row.status))}
            onAction={() => run(batch.id, () => call("advance-batch", { id: batch.id }))} />}
          <ActionButton label="取消未执行项" disabled={unknown || operation.busy || !batch.rows.some(row => row.status === "pending")}
            onAction={() => run(batch.id, () => call("cancel-batch", { id: batch.id }))} />
          <ActionButton label="下载逐行结果" intent="download" onAction={async () => saveBusinessDownload(await call("batch-results", { id: batch.id }))} />
        </Space></>}
      {batch && !unknown && !batch.rows.some(row => ["pending", "submitting", "unknown"].includes(row.status)) && <ActionButton label="准备下一批" disabled={operation.busy}
        onAction={() => operation.run(async scope => {
          await scope.release(observed!.reference, () => { setBatch(undefined); setFiles([]); setId(""); setError(undefined); });
        })} />}
    </ListSection>
  </CorePage>;
}
