/** 本人批次沿公共页面/表单/上传/表格适配。只持原操作号；未知上传只核原文件，不重发字节。 */
import { useEffect, useLayoutEffect, useRef, useState, type ComponentType } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { resolveCorePageLocation, type CoreAdminContribution } from "@rental-os/core-contracts";
import { CorePage, UnsavedChangesGuard, useCoreForm, useCorePageHost, useCoreRequest, useLocale, type CoreAdminPageAction } from "@rental-os/platform-admin/core";
import { useAdminSession } from "@rental-os/platform-admin/runtime";
import { Alert, ActionButton, Button, DataTableText, FileUpload, Form, FormSection, Input, ListSection, QueryState, RecordDetailLayout, Select, Table,
  type FileUploadItem } from "@rental-os/platform-admin/ui";
import { clearSettingsReference, readSettingsReference, retainSettingsReference } from "@rental-os/platform-admin/forms";
import { z } from "zod";
import { BeginCrmImportUploadSchema, CRM_CORE_ID, CRM_IMPORT_FIELDS, CRM_IMPORT_MAX_BYTES, CreateCrmImportBatchSchema,
  CrmIdSchema, CrmImportBatchPageSchema, CrmImportBatchSchema, CrmImportColumnsSchema, CrmImportOptionsSchema,
  CrmImportReceiptLookupSchema, CrmImportReceiptSchema, CrmImportRowPageSchema, CrmImportSourceSchema, CrmImportUploadSessionSchema, PreviewCrmImportSchema,
  type CrmImportBatch, type CrmImportReceipt, type CrmImportRow } from "@rental-os/crm-core/contracts";

export const crmImportPermissions = [{ resource: "data", action: "import" }];
const reference = z.discriminatedUnion("kind", [z.object({ kind: z.literal("command"), operationId: CrmIdSchema }).strict(),
  z.object({ kind: z.literal("upload"), operationId: CrmIdSchema }).strict()]);
type Reference = z.infer<typeof reference>;
const storage = () => { try { return window.localStorage; } catch { return undefined; } };
const parseReference = (value: unknown) => { const parsed = reference.safeParse(value); return parsed.success ? parsed.data : null; };
const labels: Record<CrmImportRow["state"], [string, string]> = { pending: ["待提交（预览）", "Pending (preview)"], processing: ["处理中", "Processing"],
  committed: ["已提交", "Committed"], rejected: ["确定拒绝", "Rejected"], dependency_unmet: ["依赖未满足", "Dependency unmet"],
  unknown: ["待核对", "Unknown"], cancelled: ["已取消", "Cancelled"] };
function useImportOperation(scope: string, batchId?: string) {
  const host = useCorePageHost(), { request, queryKey } = useCoreRequest(), session = useAdminSession(), client = useQueryClient();
  const key = JSON.stringify(["core-operation", session.tenant?.tenantId, session.user?.id, CRM_CORE_ID, "import", scope, batchId]);
  const read = () => readSettingsReference(storage(), key, parseReference), [journal, setJournal] = useState(read);
  const [busy, setBusy] = useState(false), [failure, setFailure] = useState(false), [denied, setDenied] = useState(false);
  const active = useRef(false), current = useRef<AbortController | undefined>(undefined);
  // 公共原引用不可改写。派发标记另用同一操作号的不可变引用，不能先清旧引用再换上传阶段。
  const markerKey = (operationId: string) => JSON.stringify([key, operationId, "put-attempted"]);
  const marker = (operationId: string) => readSettingsReference(storage(), markerKey(operationId), value => {
    const parsed = z.object({ operationId: CrmIdSchema }).strict().safeParse(value); return parsed.success && parsed.data.operationId === operationId ? parsed.data : null;
  });
  const currentMarker = journal.pending?.kind === "upload" ? marker(journal.pending.operationId) : { pending: null, blocked: false };
  useLayoutEffect(() => { active.current = true; return () => { active.current = false; current.current?.abort(); }; }, []);
  useEffect(() => { const changed = (event: StorageEvent) => { if (event.key === null || event.key === key || journal.pending?.kind === "upload" && event.key === markerKey(journal.pending.operationId)) setJournal(read()); };
    window.addEventListener("storage", changed); return () => window.removeEventListener("storage", changed); }, [key, journal.pending?.operationId]);
  const finish = async (original: Reference) => {
    if (!active.current) return;
    if (original.kind === "upload") clearSettingsReference(storage(), markerKey(original.operationId), { operationId: original.operationId });
    clearSettingsReference(storage(), key, original); setJournal(read()); await client.invalidateQueries({ queryKey, refetchType: "none" });
  };
  const retain = (original: Reference) => { retainSettingsReference(storage(), key, original); const value = read(); setJournal(value);
    if (value.blocked || value.pending?.operationId !== original.operationId || value.pending.kind !== original.kind) throw Error("CRM import journal unavailable"); };
  const run = async <T,>(work: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    if (current.current || !active.current || !session.tenant?.tenantId || !session.user?.id || denied
      || !host.canAccess(CRM_CORE_ID, crmImportPermissions)) throw Error("CRM import operation unavailable");
    const controller = new AbortController(); current.current = controller; setBusy(true); setFailure(false);
    try {
      if (!navigator.locks) throw Error("CRM import operation lock unavailable");
      return await navigator.locks.request(key, { ifAvailable: true }, async lock => { if (!lock || controller.signal.aborted) throw Error("CRM import operation busy"); return work(controller.signal); });
    } catch (error) {
      if (active.current) { setFailure(true); const status = (error as { response?: { status?: number } })?.response?.status;
        if (status === 403 || status === 404) { setDenied(true); client.removeQueries({ queryKey }); } }
      throw error;
    } finally { current.current = undefined; if (active.current) setBusy(false); }
  };
  const confirm = async (original: Reference, value: unknown, action?: CrmImportReceipt["action"]) => {
    const receipt = CrmImportReceiptSchema.parse(value);
    if (original.kind !== "command" || receipt.operationId !== original.operationId || batchId && receipt.batchId !== batchId || action && receipt.action !== action)
      throw Error("CRM import receipt mismatch"); await finish(original); return receipt;
  };
  const fileBase = `/import-batches/${encodeURIComponent(batchId ?? "")}/source`;
  const complete = async (signal: AbortSignal, original: Reference, expected: z.infer<typeof CrmImportUploadSessionSchema>) => {
    const result = CrmImportSourceSchema.parse(await request(`${fileBase}/upload/${encodeURIComponent(expected.sessionId)}/complete`, {
      method: "post", data: {}, signal, retryAuthentication: false, timeout: 60_000 }));
    if (result.fileAssetId !== expected.fileAssetId || signal.aborted) throw Error("CRM import source result mismatch");
    await finish(original); return result;
  };
  return { journal, busy, failure, denied, markerBlocked: currentMarker.blocked,
    uploadPrepared: journal.pending?.kind === "upload" && !currentMarker.blocked && !currentMarker.pending,
    locked: busy || denied || journal.blocked || currentMarker.blocked || Boolean(journal.pending),
    command: (path: string, action: CrmImportReceipt["action"], build: (id: string) => unknown) => run(async signal => {
      const loaded = read(); if (loaded.blocked || loaded.pending) throw Error("CRM original import operation unresolved");
      const original: Reference = { kind: "command", operationId: crypto.randomUUID() }, command = build(original.operationId); retain(original);
      let value: unknown;
      try { value = await request(path, { method: "post", data: command, signal, retryAuthentication: false, timeout: 60_000 }); }
      catch (error) { const response = (error as { response?: { status?: number; data?: { code?: string } } })?.response;
        if (active.current && (response?.status === 400 && response.data?.code === "input_invalid" || response?.status === 403 && response.data?.code === "denied"
          || response?.status === 404 && response.data?.code === "not_found" || response?.status === 409 && ["revision_conflict", "state_conflict"].includes(response.data?.code ?? ""))) await finish(original);
        throw error; }
      return confirm(original, value, action);
    }),
    reconcile: () => run(async signal => {
      const original = read().pending; if (!original) throw Error("CRM original import operation missing");
      if (original.kind === "command") {
        const result = CrmImportReceiptLookupSchema.parse(await request(`/import-operations/${encodeURIComponent(original.operationId)}`, { signal, retryAuthentication: false }));
        if (result.status !== "recorded") throw Error("CRM import result remains unknown"); return confirm(original, result.receipt);
      }
      const session = CrmImportUploadSessionSchema.parse(await request(`${fileBase}/operations/${encodeURIComponent(original.operationId)}`, { signal, retryAuthentication: false }));
      const dispatch = marker(original.operationId); if (dispatch.blocked) throw Error("CRM original upload dispatch evidence unavailable");
      if (!dispatch.pending && session.status === "pending_upload") throw Error("CRM original CSV session is prepared; explicitly continue it with the selected file");
      await complete(signal, original, session); return undefined;
    }),
    upload: (file: File, resume: boolean) => run(async signal => {
      const loaded = read(); if (!batchId || loaded.blocked || (resume ? loaded.pending?.kind !== "upload" || marker(loaded.pending.operationId).blocked || marker(loaded.pending.operationId).pending : loaded.pending))
        throw Error("CRM import upload unavailable");
      const original: Reference = resume && loaded.pending?.kind === "upload" ? loaded.pending : { kind: "upload", operationId: crypto.randomUUID() };
      const command = BeginCrmImportUploadSchema.parse({ operationId: original.operationId, fileName: file.name, mimeType: "text/csv", sizeBytes: file.size });
      if (!/\.csv$/iu.test(file.name)) throw Error("CRM source must be a CSV file"); retain(original);
      const session = CrmImportUploadSessionSchema.parse(await request(`${fileBase}/upload`, { method: "post", data: command, signal, retryAuthentication: false }));
      if (session.status === "pending_upload") {
        if (!session.uploadUrl || signal.aborted) throw Error("CRM original upload URL unavailable");
        const dispatch = marker(original.operationId); if (dispatch.blocked || dispatch.pending) throw Error("CRM original CSV bytes may already be dispatched");
        retainSettingsReference(storage(), markerKey(original.operationId), { operationId: original.operationId });
        const recorded = marker(original.operationId); setJournal(read()); if (recorded.blocked || !recorded.pending || signal.aborted) throw Error("CRM upload dispatch marker unavailable");
        const response = await fetch(session.uploadUrl, { method: "PUT", body: file, headers: session.uploadHeaders, signal,
          redirect: "error", credentials: "omit", referrerPolicy: "no-referrer" });
        if (!response.ok || signal.aborted) throw Error("CRM original CSV upload needs reconciliation");
        return complete(signal, original, session);
      }
      return complete(signal, original, session);
    }) };
}
function OperationNotice({ operation, onReceipt }: { operation: ReturnType<typeof useImportOperation>; onReceipt?(receipt: CrmImportReceipt): void | Promise<void> }) {
  const { locale } = useLocale(), text = (zh: string, en: string) => locale === "en-US" ? en : zh;
  return <>
    {(operation.journal.blocked || operation.markerBlocked) && <Alert type="error" title={text("原操作存储不可用，提交已暂停", "Original operation storage is unavailable")} />}
    {operation.journal.pending && <Alert type="warning" title={text("先核对原操作", "Check the original operation first")} description={<>
      <p>{operation.journal.pending.operationId}</p><ActionButton label={text("核对原结果", "Reconcile original result")} disabled={operation.busy || operation.denied}
        onAction={async () => { const receipt = await operation.reconcile(); if (receipt) await onReceipt?.(receipt); }} />
    </>} />}
    {operation.failure && <Alert type="error" title={text("操作未确认，请核原批次、文件和当前权限", "Check the original batch, source and current access")}
      description={text("字节上传结果未知时，只完成或核对原上传，不再次发送文件。", "For an unknown upload, complete or reconcile the original session without sending the file again.")} />}
    {operation.denied && <Alert type="error" title={text("当前权限或归属已变化，请重新进入获权入口", "Access or ownership changed; reopen an authorized entry")} />}
  </>;
}
function ImportList() {
  const host = useCorePageHost(), { request, queryKey } = useCoreRequest(), { locale } = useLocale();
  const text = (zh: string, en: string) => locale === "en-US" ? en : zh;
  const [after, setAfter] = useState<string>();
  const query = useQuery({ queryKey: [...queryKey, "import-batches", after], retry: false, refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => CrmImportBatchPageSchema.parse(await request("/import-batches/query", { method: "post", data: { after }, signal, retryAuthentication: false })) });
  const actions: CoreAdminPageAction<unknown>[] = [{ id: "create", kind: "navigate", emphasis: "primary", label: text("新建批次", "New batch"),
    permissions: crmImportPermissions, to: { coreId: CRM_CORE_ID, pageId: "import-create" } },
    { id: "refresh", kind: "command", label: text("重新读取", "Refresh"), execute: () => query.refetch({ throwOnError: true }), disabled: query.isFetching }];
  return <CorePage summary={text("本人 CSV 批次；预览不会创建业务对象", "Own CSV batches; previews do not create business records")} actions={actions}>
    <QueryState loading={query.isPending || query.isFetching} error={query.error} onRetry={() => query.refetch({ throwOnError: true })}>
      {query.data && !query.error && !query.isFetching && <ListSection title={text("导入批次", "Import batches")}><Table<CrmImportBatch>
        rowKey="id" dataSource={query.data.rows} pagination={false} columns={[
          { title: text("批次", "Batch"), key: "batch", render: (_, row) => <DataTableText primary={row.name} secondary={row.id} /> },
          { title: text("状态", "State"), key: "state", render: (_, row) => row.state === "validated" ? text("已有预览", "Preview saved") : text("草稿", "Draft") },
          { title: text("CSV 源文件", "CSV source"), key: "source", render: (_, row) => row.source?.fileName ?? text("尚未冻结", "Not frozen") },
          { title: text("修订", "Revision"), dataIndex: "revision" },
          { title: text("操作", "Actions"), key: "actions", render: (_, row) => <Button onClick={() => host.navigate(resolveCorePageLocation(host.pages,
            { coreId: CRM_CORE_ID, pageId: "import-detail", params: { batchId: row.id } }))}>{text("查看", "View")}</Button> }
        ]} />
        {after && <Button onClick={() => setAfter(undefined)}>{text("第一页", "First page")}</Button>}
        {query.data.next && <Button onClick={() => setAfter(query.data!.next)}>{text("下一页", "Next page")}</Button>}
      </ListSection>}
    </QueryState>
  </CorePage>;
}
function ImportCreate() {
  const host = useCorePageHost(), operation = useImportOperation("create"), { locale } = useLocale(), [form] = Form.useForm<{ name: string }>();
  const text = (zh: string, en: string) => locale === "en-US" ? en : zh;
  const open = (receipt: CrmImportReceipt) => host.navigate(resolveCorePageLocation(host.pages, { coreId: CRM_CORE_ID, pageId: "import-detail", params: { batchId: receipt.batchId } }));
  const editor = useCoreForm({ form, disabled: operation.locked, onSave: async values => {
    const receipt = await operation.command("/import-batches", "created", operationId => CreateCrmImportBatchSchema.parse({ operationId, name: values.name })); open(receipt);
  } });
  return <Form form={form} layout="vertical" {...editor.formProps} clearOnDestroy>
    <UnsavedChangesGuard dirty={editor.dirty || Boolean(operation.journal.pending)} busy={editor.busy || operation.busy} />
    <CorePage<{ name: string }> actions={[{ id: "save", kind: "save", form, onSave: editor.submit, emphasis: "primary", permissions: crmImportPermissions,
      label: text("保存批次", "Save batch"), disabled: editor.busy || operation.locked }]}>
      <OperationNotice operation={operation} onReceipt={open} />
      <FormSection title={text("批次资料", "Batch details")} description={text("先保存批次，再上传 CSV。批次仅属于当前本人。", "Save the batch before uploading CSV. This batch belongs to you.")}>
        <Form.Item name="name" label={text("批次名称", "Batch name")} rules={[{ required: true }]}><Input maxLength={160} disabled={operation.locked} /></Form.Item>
      </FormSection>
    </CorePage>
  </Form>;
}
function ImportDetail({ batchId }: { batchId: string }) {
  const host = useCorePageHost(), { request, queryKey } = useCoreRequest(), { locale } = useLocale(), operation = useImportOperation("batch", batchId);
  const text = (zh: string, en: string) => locale === "en-US" ? en : zh;
  const [file, setFile] = useState<FileUploadItem[]>([]), [columns, setColumns] = useState<z.infer<typeof CrmImportColumnsSchema>>();
  const [after, setAfter] = useState(0), [form] = Form.useForm<{ mapping: Partial<Record<typeof CRM_IMPORT_FIELDS[number], string>> }>();
  const base = `/import-batches/${encodeURIComponent(batchId)}`;
  const query = useQuery({ queryKey: [...queryKey, "import-batch", batchId], retry: false, refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => CrmImportBatchSchema.parse(await request(base, { signal, retryAuthentication: false })) });
  const options = useQuery({ queryKey: [...queryKey, "import-options"], retry: false, refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => CrmImportOptionsSchema.parse(await request("/import-options", { signal, retryAuthentication: false })) });
  const batch = !query.error && !query.isFetching ? query.data : undefined, ready = Boolean(batch && options.data && !options.error && !options.isFetching);
  const previewId = batch?.preview?.id;
  const rows = useQuery({ queryKey: [...queryKey, "import-rows", batchId, previewId, after], enabled: Boolean(previewId), retry: false, refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => CrmImportRowPageSchema.parse(await request(`${base}/rows/query`, { method: "post", data: { previewId, after }, signal, retryAuthentication: false })) });
  const refresh = async () => { setColumns(undefined); setAfter(0); await query.refetch({ throwOnError: true }); };
  const selected = file[0]?.file, prepared = operation.uploadPrepared;
  const editor = useCoreForm({ form, disabled: !ready || operation.locked || !columns || columns.fileAssetId !== batch?.source?.fileAssetId
    || columns.contentHash !== batch?.source?.contentHash,
    onSave: async values => {
      if (!batch?.source || !columns || columns.fileAssetId !== batch.source.fileAssetId || columns.contentHash !== batch.source.contentHash) throw Error("CRM original source changed");
      await operation.command(`${base}/preview`, "previewed", operationId => PreviewCrmImportSchema.parse({ operationId, expectedRevision: batch.revision,
        fileAssetId: batch.source!.fileAssetId, contentHash: batch.source!.contentHash, templateVersion: 1, mappingVersion: 1,
        mapping: CRM_IMPORT_FIELDS.filter(field => values.mapping?.[field]).map(field => ({ field, column: values.mapping[field] })) }));
      await refresh();
    } });
  const downloadTemplate = async () => {
    const current = CrmImportOptionsSchema.parse(await request("/import-options", { retryAuthentication: false }));
    const url = URL.createObjectURL(new Blob(["\ufeff", current.templateCsv], { type: "text/csv;charset=utf-8" }));
    try { const anchor = document.createElement("a"); anchor.href = url; anchor.download = "crm-import-v1.csv"; anchor.click(); } finally { URL.revokeObjectURL(url); }
  };
  const inspect = async () => {
    setColumns(undefined); const result = CrmImportColumnsSchema.parse(await request(`${base}/source/columns`, { method: "post", retryAuthentication: false, timeout: 60_000 }));
    if (result.fileAssetId !== batch?.source?.fileAssetId || result.contentHash !== batch.source.contentHash) throw Error("CRM CSV headers no longer match the batch");
    form.setFieldsValue({ mapping: Object.fromEntries(CRM_IMPORT_FIELDS.map(field => [field, result.headers.includes(field) ? field : ""])) }); setColumns(result);
  };
  const actions: CoreAdminPageAction<{ mapping: Partial<Record<typeof CRM_IMPORT_FIELDS[number], string>> }>[] = [
    { id: "back", kind: "navigate", slot: "navigation", label: text("返回批次", "Back to batches"), to: { coreId: CRM_CORE_ID, pageId: "imports" } },
    { id: "refresh", kind: "command", label: text("重新读取", "Refresh"), execute: refresh, disabled: query.isFetching || operation.busy },
    { id: "template", kind: "command", label: text("下载模板", "Download template"), execute: downloadTemplate, disabled: !ready || operation.busy },
    { id: "inspect", kind: "command", label: text("读取表头", "Read headers"), execute: inspect, disabled: !ready || operation.locked || !batch?.source || !options.data?.fileAvailable },
    { id: "preview", kind: "save", emphasis: "primary", label: text("保存预览", "Save preview"), form, onSave: editor.submit,
      permissions: crmImportPermissions, disabled: editor.busy || !ready || operation.locked || !columns || columns.fileAssetId !== batch?.source?.fileAssetId || columns.contentHash !== batch?.source?.contentHash }
  ];
  return <Form form={form} layout="vertical" {...editor.formProps} clearOnDestroy>
    <UnsavedChangesGuard dirty={editor.dirty || Boolean(operation.journal.pending)} busy={editor.busy || operation.busy} />
    <CorePage actions={actions} summary={batch ? `${batch.name} · ${text("修订", "Revision")} ${batch.revision}` : undefined}>
      <OperationNotice operation={operation} onReceipt={refresh} />
      <QueryState loading={query.isPending || query.isFetching || options.isPending || options.isFetching} error={query.error || options.error}
        onRetry={async () => { await query.refetch({ throwOnError: true }); await options.refetch({ throwOnError: true }); }}>
        {ready && batch && options.data && !operation.denied && <RecordDetailLayout title={batch.name} header={<></>}
          onBack={() => host.navigate(resolveCorePageLocation(host.pages, { coreId: CRM_CORE_ID, pageId: "imports" }))}
          facts={[{ key: "name", label: text("批次", "Batch"), value: batch.name },
            { key: "state", label: text("状态", "State"), value: batch.state === "validated" ? text("已有预览", "Preview saved") : text("草稿", "Draft") },
            { key: "revision", label: text("修订", "Revision"), value: batch.revision },
            { key: "rows", label: text("预览行数", "Preview rows"), value: batch.preview?.rowCount ?? "—" }]}>
          {!options.data.fileAvailable && <Alert type="warning" title={text("CSV 文件能力不可用", "CSV storage unavailable")}
            description={text("需由宿主配置实际对象存储；批次草稿保留。", "Configure actual object storage in the host; batch drafts are retained.")} />}
          <Alert type="info" title={text("本页只准备与预览，逐行执行尚未开放", "Preparation and preview only; row execution is not yet available")}
            description={text("相同名称不自动关联，不导入同意证明或历史审计。新客户和线索沿当前本人负责人。", "Names never link records automatically. Consent and historical audit are not imported. New customers and leads are owned by the current member.")} />
          <FormSection title={text("冻结源文件", "Frozen source")} description={text("UTF-8 CSV，最多 1MB、500 个数据行；来源 ID 见下方。替换文件后须重新预览。", "UTF-8 CSV, up to 1MB and 500 rows. Source IDs are listed below. Replacing a file requires a new preview.")}>
            {batch.source && <Alert type="info" title={batch.source.fileName} description={`${batch.source.fileAssetId} · SHA-256 ${batch.source.contentHash}`} />}
            <FileUpload accept=".csv" maxSize={CRM_IMPORT_MAX_BYTES} multiple={false} value={file} onChange={setFile}
              disabled={!options.data.fileAvailable || operation.busy || operation.denied || operation.journal.blocked || Boolean(operation.journal.pending) && !prepared} />
            <ActionButton label={prepared ? text("继续原上传", "Continue original upload") : text("上传并冻结", "Upload and freeze")}
              disabled={!selected || Boolean(file[0]?.error) || !options.data.fileAvailable || operation.busy || operation.denied || operation.journal.blocked || operation.markerBlocked || Boolean(operation.journal.pending) && !prepared}
              onAction={async () => { if (!selected) throw Error("CRM CSV selection missing"); await operation.upload(selected, prepared); setFile([]); await refresh(); }} />
            <p>{text("有效来源", "Active sources")}：{options.data.sources.map(source => `${source.name} (${source.id})`).join("、")}</p>
          </FormSection>
          {columns && columns.fileAssetId === batch.source?.fileAssetId && columns.contentHash === batch.source.contentHash && <FormSection
            title={text("字段映射", "Field mapping")} description={text("recordType、rowKey 必须映射；非空字段不能静默忽略。tags 为 JSON 字符串数组。", "Map recordType and rowKey. Nonempty fields cannot be silently ignored. tags is a JSON string array.")}>
            {CRM_IMPORT_FIELDS.map(field => <Form.Item key={field} name={["mapping", field]} label={field} rules={[{ required: field === "recordType" || field === "rowKey" }]}>
              <Select disabled={operation.locked || editor.busy} options={[{ value: "", label: text("不映射空列", "Leave empty column unmapped") }, ...columns.headers.map(header => ({ value: header, label: header }))]} />
            </Form.Item>)}
          </FormSection>}
          {batch.preview && <>
            <Alert type="info" title={`${text("原预览", "Original preview")} ${batch.preview.id}`} description={Object.entries(batch.preview.counts)
              .map(([state, count]) => `${text(labels[state as CrmImportRow["state"]][0], labels[state as CrmImportRow["state"]][1])} ${count}`).join(" · ")} />
            <QueryState loading={rows.isPending || rows.isFetching} error={rows.error} onRetry={() => rows.refetch({ throwOnError: true })}>
              {rows.data && !rows.error && !rows.isFetching && rows.data.previewId === batch.preview.id && <ListSection title={text("逐行结果", "Row results")}>
                <Table<CrmImportRow> rowKey="rowNumber" dataSource={rows.data.rows} pagination={false} columns={[
                  { title: text("行", "Row"), key: "row", render: (_, row) => <DataTableText primary={`${row.rowNumber} · ${row.rowKey ?? "—"}`} secondary={row.operationId} /> },
                  { title: text("对象", "Record"), key: "record", render: (_, row) => <DataTableText primary={row.redacted ? text("正文已隐藏", "Redacted") : row.name ?? "—"} secondary={row.recordType} /> },
                  { title: text("状态", "State"), key: "state", render: (_, row) => text(labels[row.state][0], labels[row.state][1]) },
                  { title: text("依赖", "Dependencies"), key: "dependencies", render: (_, row) => row.dependencies.join("、") || "—" },
                  { title: text("拒绝原因", "Issues"), key: "issues", render: (_, row) => row.issues.map(issue => `${issue.field ? `${issue.field}：` : ""}${issue.message}`).join("；") || "—" }
                ]} />
                {after > 0 && <Button onClick={() => setAfter(0)}>{text("第一页", "First page")}</Button>}
                {rows.data.next !== undefined && <Button onClick={() => setAfter(rows.data!.next!)}>{text("下一页", "Next page")}</Button>}
              </ListSection>}
            </QueryState>
          </>}
        </RecordDetailLayout>}
      </QueryState>
    </CorePage>
  </Form>;
}
export function crmImportPages(): CoreAdminContribution<ComponentType>['pages'] {
  const List = () => { const host = useCorePageHost(); return <ImportList key={host.lifetimeKey} />; };
  const Create = () => { const host = useCorePageHost(); return <ImportCreate key={host.lifetimeKey} />; };
  const Detail = () => { const host = useCorePageHost(); return <ImportDetail key={JSON.stringify([host.lifetimeKey, host.params?.batchId])} batchId={CrmIdSchema.parse(host.params?.batchId)} />; };
  return [{ id: "imports", path: "/imports", title: { default: "导入批次", translations: { "en-US": "Import batches" } }, menu: { order: 71 }, permissions: crmImportPermissions, component: List },
    { id: "import-create", path: "/imports/new", title: { default: "新建导入批次", translations: { "en-US": "New import batch" } }, parent: "imports", permissions: crmImportPermissions, component: Create },
    { id: "import-detail", path: "/imports/:batchId", title: { default: "导入预览", translations: { "en-US": "Import preview" } }, parent: "imports", permissions: crmImportPermissions, component: Detail }];
}
