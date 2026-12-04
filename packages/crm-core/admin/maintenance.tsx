/** 客户维护只贡献获权业务页面；表单、列表、动作和布局均消费底座正式适配，不另建视觉或会话规范。 */
import { useEffect, useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import { resolveCorePageLocation, type CoreAdminContribution } from "@rental-os/core-contracts";
import { CorePage, CoreList, UnsavedChangesGuard, useCoreForm, useCorePageHost, useLocale } from "@rental-os/platform-admin/core";
import { useAdminSession } from "@rental-os/platform-admin/runtime";
import { ActionButton, Alert, Button, Checkbox, DataTableText, Form, FormSection, Input, QueryState, RecordDetailStack, RecordFacts, SaveButton, Select, Table } from "@rental-os/platform-admin/ui";
import { CRM_CORE_ID, CrmMaintenanceInputSchema, CreateCrmMaintenanceSchema, UpdateCrmMaintenanceSchema, PublishCrmMaintenanceSchema, DisableCrmMaintenanceSchema,
  CrmMaintenancePageSchema, CrmMaintenanceReadSchema, CrmMaintenancePreviewSchema, CrmMaintenanceTriggerPageSchema, CrmMaintenanceOptionsSchema,
  CrmMaintenanceReceiptSchema, CrmMaintenanceReceiptLookupSchema, type CrmMaintenanceRecipe, type CrmMaintenanceInput, type CrmMaintenanceBasis } from "@rental-os/crm-core/contracts";
import { useMaintenanceOperation, MaintenanceFeedback } from "./maintenance-operation";
import type { z } from "zod";
const permissions = [{ resource: "maintenance", action: "read" }, { resource: "customer", action: "read" }];
const scenarios = { welcome: ["新客户欢迎", "New customer welcome"], "follow-up-due": ["待办到期跟进", "Due follow-up"],
  uncontacted: ["长时间未联系", "Uncontacted"], "opportunity-stalled": ["商机阶段停留", "Opportunity stage dwell"], "post-win": ["赢单后复访", "Post-win follow-up"],
  dormant: ["沉默客户唤醒", "Dormant customer"], renewal: ["有依据的续约提醒", "Sourced renewal reminder"] } as const;
const states = { draft: ["草稿", "Draft"], active: ["已发布", "Published"], paused: ["已停用", "Disabled"] } as const;
const workers = { running: ["正在运行", "Running"], stopped: ["已停止", "Stopped"], disabled: ["未选装", "Disabled"], unavailable: ["不可用", "Unavailable"] } as const;
function useOperation(id?: string) { return useMaintenanceOperation({ resource: "maintenance", scope: [id ?? "new"], result: CrmMaintenanceReceiptSchema,
  lookup: CrmMaintenanceReceiptLookupSchema, matches: value => !id || value.recipeId === id }); }
type Operation = ReturnType<typeof useOperation>;
type Values = { name: string; scenario: keyof typeof scenarios; days: string | number; advanceDays: string | number; stageId?: string;
  kind?: "person" | "organization"; lifecycle?: "prospect" | "customer" | "inactive"; sourceId?: string; tags: string;
  minimumAgeDays?: string | number; sinceContactDays?: string | number; maxCustomers: string | number; reason: string };
function definitionFrom(values: Values) {
  const scenario = values.scenario === "uncontacted" || values.scenario === "dormant" || values.scenario === "post-win" ? { kind: values.scenario, days: Number(values.days) }
    : values.scenario === "opportunity-stalled" ? { kind: values.scenario, stageId: values.stageId, days: Number(values.days) }
    : values.scenario === "renewal" ? { kind: values.scenario, advanceDays: Number(values.advanceDays) } : { kind: values.scenario };
  return CrmMaintenanceInputSchema.parse({ name: values.name, scenario, criteria: { ...(values.kind ? { kind: values.kind } : {}),
    ...(values.lifecycle ? { lifecycle: values.lifecycle } : {}), ...(values.sourceId ? { sourceId: values.sourceId } : {}),
    ...(values.scenario !== "welcome" && values.minimumAgeDays ? { minimumAgeDays: Number(values.minimumAgeDays) } : {}),
    ...(values.scenario !== "welcome" && values.sinceContactDays ? { sinceContactDays: Number(values.sinceContactDays) } : {}), tagsAll: values.tags.split(/\r?\n/).map(t => t.trim()).filter(Boolean) },
    maxCustomers: Number(values.maxCustomers), reentry: "once_per_basis" });
}
function initial(definition?: CrmMaintenanceInput): Values { return { name: definition?.name ?? "", scenario: definition?.scenario.kind ?? "uncontacted",
  days: definition?.scenario && "days" in definition.scenario ? definition.scenario.days : 30, advanceDays: definition?.scenario.kind === "renewal" ? definition.scenario.advanceDays : 14,
  stageId: definition?.scenario.kind === "opportunity-stalled" ? definition.scenario.stageId : undefined,
  kind: definition?.criteria.kind, lifecycle: definition?.criteria.lifecycle, sourceId: definition?.criteria.sourceId,
  tags: definition?.criteria.tagsAll.join("\n") ?? "", minimumAgeDays: definition?.criteria.minimumAgeDays, sinceContactDays: definition?.criteria.sinceContactDays,
  maxCustomers: definition?.maxCustomers ?? 100, reason: "" }; }
function basisText(basis: CrmMaintenanceBasis) {
  return basis.kind === "contact" ? basis.baselineAt : basis.at;
}
function Editor({ recipe, operation, close }: { recipe?: CrmMaintenanceRecipe; operation: Operation; close(): void }) {
  const { locale } = useLocale(), text = (zh: string, en: string) => locale === "en-US" ? en : zh, [form] = Form.useForm<Values>();
  const kind = Form.useWatch("scenario", form) ?? recipe?.definition.scenario.kind ?? "uncontacted", [preview, setPreview] = useState<z.infer<typeof CrmMaintenancePreviewSchema>>();
  const options = useQuery({ queryKey: [...operation.queryKey, "maintenance-options"], enabled: operation.can("manage"), retry: false, gcTime: 0,
    refetchOnWindowFocus: false, meta: { liveRefresh: false }, queryFn: async ({ signal }) => CrmMaintenanceOptionsSchema.parse(await operation.request("/maintenance/options", { method: "post", data: {}, signal })) });
  const editor = useCoreForm({ form, permissions: [...permissions, { resource: "maintenance", action: "manage" }], disabled: operation.blocked || !operation.can("manage"),
    onSave: values => operation.dispatch("manage", recipe ? `/maintenance/${encodeURIComponent(recipe.id)}/update` : "/maintenance", () => recipe
      ? UpdateCrmMaintenanceSchema.parse({ ...definitionFrom(values), operationId: crypto.randomUUID(), expectedRevision: recipe.revision, reason: values.reason })
      : CreateCrmMaintenanceSchema.parse({ ...definitionFrom(values), operationId: crypto.randomUUID(), reason: values.reason })) });
  const disabled = editor.busy || operation.blocked || !operation.can("manage");
  const readPreview = async () => {
    const values = await form.validateFields(), definition = definitionFrom(values); if (disabled) throw Error("CRM maintenance preview unavailable");
    const value = CrmMaintenancePreviewSchema.parse(await operation.request("/maintenance/preview", { method: "post", data: definition }));
    if (operation.isActive() && operation.can("manage") && JSON.stringify(definitionFrom(form.getFieldsValue(true))) === JSON.stringify(definition)) setPreview(value);
  };
  return <Form form={form} layout="vertical" initialValues={initial(recipe?.definition)} {...editor.formProps}
    onValuesChange={(changed, values) => { editor.formProps.onValuesChange?.(changed, values); setPreview(undefined); }}>
    <UnsavedChangesGuard dirty={editor.dirty || Boolean(operation.journal.pending)} busy={editor.busy || operation.busy} />
    <RecordDetailStack><FormSection title={text("维护条件", "Maintenance criteria")}>
      <Form.Item name="name" label={text("名称", "Name")} rules={[{ required: true }]}><Input maxLength={100} disabled={disabled} /></Form.Item>
      <Form.Item name="scenario" label={text("维护场景", "Scenario")} rules={[{ required: true }]}><Select disabled={disabled}
        options={Object.entries(scenarios).map(([value, labels]) => ({ value, label: text(labels[0], labels[1]) }))} /></Form.Item>
      {["uncontacted", "dormant", "post-win", "opportunity-stalled"].includes(kind) && <Form.Item name="days" label={text("达到天数", "Elapsed days")} rules={[{ required: true }]}
        help={kind === "post-win" ? text("从原赢单记录时间计算。", "Measured from the original win record.") : undefined}><Input type="number" min={1} max={3650} disabled={disabled} /></Form.Item>}
      {kind === "renewal" && <Form.Item name="advanceDays" label={text("到期前多少天", "Days before expiry")} rules={[{ required: true }]}><Input type="number" min={1} max={365} disabled={disabled} /></Form.Item>}
      {kind === "opportunity-stalled" && <Form.Item name="stageId" label={text("指定销售阶段", "Sales stage")} rules={[{ required: true }]}><Select disabled={disabled || options.isFetching || Boolean(options.error)}
        options={options.error ? [] : (options.data?.stages ?? []).map(stage => ({ value: stage.id, label: stage.name }))} /></Form.Item>}
      <Form.Item name="kind" label={text("客户类型", "Customer type")}><Select allowClear disabled={disabled} options={[{ value: "organization", label: text("企业", "Organization") }, { value: "person", label: text("个人", "Person") }]} /></Form.Item>
      <Form.Item name="lifecycle" label={text("生命周期", "Lifecycle")}><Select allowClear disabled={disabled} options={[{ value: "prospect", label: text("潜在客户", "Prospect") },
        { value: "customer", label: text("客户", "Customer") }, { value: "inactive", label: text("不活跃", "Inactive") }]} /></Form.Item>
      <Form.Item name="sourceId" label={text("来源", "Source")}><Select allowClear disabled={disabled || options.isFetching || Boolean(options.error)}
        options={options.error ? [] : (options.data?.sources ?? []).map(source => ({ value: source.id, label: source.name }))} /></Form.Item>
      <Form.Item name="tags" label={text("须同时具有的人工标签", "Required manual tags")} help={text("每行一个，与现有标签精确匹配。", "One per line, matched against existing tags.")}><Input.TextArea rows={3} disabled={disabled} /></Form.Item>
      {kind !== "welcome" && <><Form.Item name="minimumAgeDays" label={text("建档至少多少天（可选）", "Minimum customer age (optional)")}><Input type="number" min={1} max={3650} disabled={disabled} /></Form.Item>
        <Form.Item name="sinceContactDays" label={text("未联系至少多少天（可选）", "Minimum days since contact (optional)")}><Input type="number" min={1} max={3650} disabled={disabled} /></Form.Item></>}
      <Form.Item name="maxCustomers" label={text("单次候选人数上限", "Candidate limit")} rules={[{ required: true }]}><Input type="number" min={1} max={100} disabled={disabled} /></Form.Item>
      <Form.Item name="reason" label={text("保存原因", "Reason")} rules={[{ required: true }]}><Input maxLength={240} disabled={disabled} /></Form.Item>
    </FormSection>
    <Alert type="info" title={text("触发依据与联系批准分开", "Trigger evidence and contact approval are separate")}
      description={text("本页核定待处理触发。欢迎只处理未来创建事件；续约只读显式到期依据。每条依据在同一版本只触发一次，回复和条件变化后退出。", "This page records pending triggers. Welcome uses future creation events and renewal requires a sourced expiry. Each basis triggers once per version; replies and changed criteria end eligibility.")} />
    <ActionButton onAction={readPreview} disabled={disabled} label={text("预览当前触发", "Preview current triggers")} />
    {preview?.futureEventsOnly && <Alert type="info" title={text("欢迎委托不会补发历史客户", "Welcome does not backfill existing customers")} />}
    {preview && !preview.futureEventsOnly && <Table rowKey={row => `${row.customerId}:${row.basisHash}`} pagination={false} dataSource={preview.rows} columns={[
      { title: text("客户", "Customer"), dataIndex: "name" }, { title: text("依据时间", "Basis time"), render: (_, row: z.infer<typeof CrmMaintenancePreviewSchema>["rows"][number]) => basisText(row.basis) }]} />}
    <SaveButton form={form} onSave={editor.submit} disabled={disabled} label={text("保存草稿", "Save draft")} /><Button disabled={editor.busy || operation.busy} onClick={close}>{text("返回", "Back")}</Button>
    </RecordDetailStack>
  </Form>;
}
function Publish({ recipe, operation, worker }: { recipe: CrmMaintenanceRecipe; operation: Operation; worker: keyof typeof workers }) {
  const { locale } = useLocale(), text = (zh: string, en: string) => locale === "en-US" ? en : zh, [form] = Form.useForm<{ localTime: string; startsAt: string; endsAt: string; reason: string }>();
  const editor = useCoreForm({ form, permissions: [...permissions, { resource: "maintenance", action: "publish" }], disabled: operation.blocked || !operation.can("publish") || worker !== "running",
    onSave: values => operation.dispatch("publish", `/maintenance/${encodeURIComponent(recipe.id)}/publish`, () => PublishCrmMaintenanceSchema.parse({ operationId: crypto.randomUUID(),
      expectedRevision: recipe.revision, draftHash: recipe.definitionHash, localTime: values.localTime || "09:00", weekdays: [0, 1, 2, 3, 4, 5, 6],
      startsAt: new Date(values.startsAt).toISOString(), endsAt: new Date(values.endsAt).toISOString(), reason: values.reason })) });
  const disabled = operation.blocked || editor.busy || !operation.can("publish") || worker !== "running";
  return <Form form={form} layout="vertical" {...editor.formProps}><UnsavedChangesGuard dirty={editor.dirty || Boolean(operation.journal.pending)} busy={editor.busy || operation.busy} />
    <FormSection title={text("发布维护触发委托", "Publish maintenance trigger delegation")}>
      {recipe.definition.scenario.kind !== "welcome" && <Form.Item name="localTime" label={text("每日时间（CRM业务时区）", "Daily time in CRM time zone")} rules={[{ required: true }]}><Input type="time" disabled={disabled} /></Form.Item>}
      <Form.Item name="startsAt" label={text("生效时间（本机时区）", "Starts at in device time zone")} rules={[{ required: true }]}><Input type="datetime-local" disabled={disabled} /></Form.Item>
      <Form.Item name="endsAt" label={text("结束时间（本机时区）", "Ends at in device time zone")} rules={[{ required: true }]}><Input type="datetime-local" disabled={disabled} /></Form.Item>
      <Form.Item name="reason" label={text("发布原因", "Reason for publishing")} rules={[{ required: true }]}><Input maxLength={240} disabled={disabled} /></Form.Item>
      <SaveButton form={form} onSave={editor.submit} disabled={disabled} label={text("发布维护委托", "Publish maintenance delegation")} />
    </FormSection>
  </Form>;
}
function List() {
  const operation = useOperation(), { locale } = useLocale(), text = (zh: string, en: string) => locale === "en-US" ? en : zh;
  const [offset, setOffset] = useState(0), [limit, setLimit] = useState(20), queryKey = [...operation.queryKey, "maintenance", offset, limit];
  const query = useQuery({ queryKey, enabled: operation.can("read"), retry: false, gcTime: 0, refetchOnWindowFocus: false, meta: { liveRefresh: false },
    queryFn: async ({ signal }) => CrmMaintenancePageSchema.parse(await operation.request("/maintenance/query", { method: "post", data: { offset, limit }, signal })) });
  return <CorePage actions={operation.can("manage") ? [{ id: "new-maintenance", kind: "navigate", emphasis: "primary", label: text("新建维护配方", "New recipe"),
    permissions: [{ resource: "maintenance", action: "manage" }], to: { coreId: CRM_CORE_ID, pageId: "maintenance-create" } }] : []}>
    <MaintenanceFeedback operation={operation} />{operation.can("read") && <CoreList query={query} queryKey={queryKey} rowKey="id"
      pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }} columns={[
        { title: text("配方", "Recipe"), render: (_, row: CrmMaintenanceRecipe) => <DataTableText primary={row.definition.name} secondary={text(scenarios[row.definition.scenario.kind][0], scenarios[row.definition.scenario.kind][1])} /> },
        { title: text("状态", "State"), render: (_, row: CrmMaintenanceRecipe) => text(states[row.state][0], states[row.state][1]) },
        { title: text("发布版本", "Published version"), render: (_, row: CrmMaintenanceRecipe) => row.publication?.version ?? "—" },
        { title: text("操作", "Actions"), render: (_, row: CrmMaintenanceRecipe) => <Button disabled={query.isFetching || Boolean(query.error)} onClick={() => operation.host.navigate(resolveCorePageLocation(operation.host.pages,
          { coreId: CRM_CORE_ID, pageId: "maintenance-detail", params: { recipeId: row.id } }))}>{text("查看", "View")}</Button> }
      ]} />}</CorePage>;
}
function Detail({ id }: { id: string }) {
  const operation = useOperation(id), { locale } = useLocale(), text = (zh: string, en: string) => locale === "en-US" ? en : zh;
  const [editing, setEditing] = useState(false), [includeExited, setIncludeExited] = useState(false), [offset, setOffset] = useState(0), [limit, setLimit] = useState(20);
  const query = useQuery({ queryKey: [...operation.queryKey, "maintenance", id], enabled: operation.can("read"), retry: false, gcTime: 0, refetchOnWindowFocus: false, meta: { liveRefresh: false },
    queryFn: async ({ signal }) => CrmMaintenanceReadSchema.parse(await operation.request(`/maintenance/${encodeURIComponent(id)}/read`, { method: "post", data: {}, signal })) });
  const current = !query.error && !query.isFetching ? query.data?.recipe : undefined, triggerKey = [...operation.queryKey, "maintenance-triggers", id, current?.publication?.version, offset, limit, includeExited];
  const triggers = useQuery({ queryKey: triggerKey, enabled: Boolean(current?.publication) && operation.can("read"), retry: false, gcTime: 0, refetchOnWindowFocus: false, meta: { liveRefresh: false },
    queryFn: async ({ signal }) => CrmMaintenanceTriggerPageSchema.parse(await operation.request(`/maintenance/${encodeURIComponent(id)}/triggers/query`, { method: "post", data: { offset, limit, includeExited }, signal })) });
  useEffect(() => { if (!operation.confirmed) return; setEditing(false); setOffset(0); operation.reset(); void query.refetch(); }, [operation.confirmed?.operationId]);
  return <CorePage actions={[{ id: "back", kind: "navigate", label: text("返回维护配方", "Back to maintenance"), to: { coreId: CRM_CORE_ID, pageId: "maintenance" } },
    ...(current && !editing && current.state !== "active" && operation.can("manage") ? [{ id: "edit", kind: "open" as const, label: text("编辑条件", "Edit criteria"), open: () => setEditing(true) }] : []),
    ...(current?.state === "active" && operation.can("publish") ? [{ id: "disable", kind: "command" as const, label: text("停用配方", "Disable recipe"), disabled: operation.blocked,
      confirmation: text("停止新的维护触发，保留原执行和依据。", "Stop new triggers while retaining original execution and evidence."),
      execute: () => operation.dispatch("publish", `/maintenance/${encodeURIComponent(id)}/disable`, () => DisableCrmMaintenanceSchema.parse({ operationId: crypto.randomUUID(), expectedRevision: current.revision,
        reason: text("本人明确停用维护配方", "Owner explicitly disabled maintenance recipe") })) }] : [])]}>
    <MaintenanceFeedback operation={operation} />{operation.can("read") && <QueryState loading={query.isPending || query.isFetching} error={query.error} onRetry={() => query.refetch()}>
      {current && <RecordDetailStack><RecordFacts items={[{ key: "name", label: text("名称", "Name"), value: current.definition.name },
        { key: "scenario", label: text("场景", "Scenario"), value: text(scenarios[current.definition.scenario.kind][0], scenarios[current.definition.scenario.kind][1]) }, { key: "state", label: text("状态", "State"), value: text(states[current.state][0], states[current.state][1]) },
        { key: "version", label: text("发布版本", "Published version"), value: current.publication?.version ?? "—" }, { key: "worker", label: text("执行者", "Worker"), value: text(workers[query.data!.worker][0], workers[query.data!.worker][1]) },
        { key: "time-zone", label: text("业务时区", "Business time zone"), value: current.publication?.schedule?.timeZone ?? "—" },
        { key: "days", label: text("天数", "Days"), value: "days" in current.definition.scenario ? current.definition.scenario.days : current.definition.scenario.kind === "renewal" ? current.definition.scenario.advanceDays : "—" }]} />
        <Alert type="info" title={text("触发记录尚待业务处理", "Triggers await business processing")}
          description={text("这里显示原事实与当前条件，不代表已建立新待办、已发出消息或客户已回复。", "These are source facts and current eligibility, rather than a new task, sent message or customer reply.")} />
        {editing && <Editor key={current.revision} recipe={current} operation={operation} close={() => setEditing(false)} />}
        {!editing && <RecordFacts items={[{ key: "kind", label: text("客户类型", "Customer type"), value: current.definition.criteria.kind === "person" ? text("个人", "Person") : current.definition.criteria.kind === "organization" ? text("企业", "Organization") : text("所有类型", "All types") },
          { key: "lifecycle", label: text("生命周期", "Lifecycle"), value: current.definition.criteria.lifecycle ?? "—" },
          { key: "source", label: text("来源编号", "Source ID"), value: current.definition.criteria.sourceId ?? "—" },
          { key: "stage", label: text("指定阶段编号", "Stage ID"), value: current.definition.scenario.kind === "opportunity-stalled" ? current.definition.scenario.stageId : "—" },
          { key: "tags", label: text("人工标签", "Manual tags"), value: current.definition.criteria.tagsAll.join("、") || "—" },
          { key: "minimum-age", label: text("最少建档天数", "Minimum age"), value: current.definition.criteria.minimumAgeDays ?? "—" },
          { key: "since-contact", label: text("最少未联系天数", "Minimum days since contact"), value: current.definition.criteria.sinceContactDays ?? "—" },
          { key: "limit", label: text("单次候选人数", "Candidate limit"), value: current.definition.maxCustomers },
          { key: "ends", label: text("原委托结束时间", "Original delegation end"), value: current.publication?.endsAt ?? "—" }]} />}
        {current.publication && current.publication.definitionHash !== current.definitionHash && <Alert type="info" title={text("下方触发仍属于原发布版本", "Triggers below retain their original publication")} />}
        {!editing && current.state !== "active" && operation.can("publish") && <Publish key={current.revision} recipe={current} operation={operation} worker={query.data!.worker} />}
        {current.publication && <><Checkbox checked={includeExited} onChange={event => { setIncludeExited(event.target.checked); setOffset(0); }}>{text("包含历史退出依据", "Include exited evidence")}</Checkbox>
          <CoreList query={triggers} queryKey={triggerKey} rowKey="id" pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }} columns={[
            { title: text("客户", "Customer"), dataIndex: "name" }, { title: text("当前条件", "Current criteria"), render: (_, row: z.infer<typeof CrmMaintenanceTriggerPageSchema>["rows"][number]) => row.currentlyMatches ? text("符合", "Matches") : text("不符合", "Does not match") },
            { title: text("触发时间", "Triggered at"), dataIndex: "enteredAt" }, { title: text("退出时间", "Exited at"), dataIndex: "exitedAt" },
            { title: text("依据时间", "Basis time"), render: (_, row: z.infer<typeof CrmMaintenanceTriggerPageSchema>["rows"][number]) => basisText(row.basis) }
          ]} /></>}
      </RecordDetailStack>}
    </QueryState>}</CorePage>;
}
function Create() {
  const operation = useOperation(); useEffect(() => { const result = operation.confirmed;
    if (result) operation.host.navigate(resolveCorePageLocation(operation.host.pages, { coreId: CRM_CORE_ID, pageId: "maintenance-detail", params: { recipeId: result.recipeId } })); }, [operation.confirmed?.operationId]);
  return <CorePage><MaintenanceFeedback operation={operation} />{operation.can("manage") && <Editor operation={operation} close={() => operation.host.navigate(resolveCorePageLocation(operation.host.pages,
    { coreId: CRM_CORE_ID, pageId: "maintenance" }))} />}</CorePage>;
}
function MaintenancePage() {
  const host = useCorePageHost(), session = useAdminSession(), id = host.params?.recipeId;
  const key = JSON.stringify([host.lifetimeKey, session.tenant?.tenantId, session.user?.id, host.page.definition.id, id]);
  return host.page.definition.id === "maintenance-create" ? <Create key={key} /> : id ? <Detail key={key} id={id} /> : <List key={key} />;
}
export function crmMaintenancePages(): CoreAdminContribution<ComponentType>["pages"] { return [
  { id: "maintenance", path: "/maintenance", title: { default: "客户维护配方", translations: { "en-US": "Customer maintenance recipes" } }, menu: { order: 86 }, permissions, component: MaintenancePage },
  { id: "maintenance-create", path: "/maintenance/new", parent: "maintenance", title: { default: "新建维护配方", translations: { "en-US": "New maintenance recipe" } }, permissions: [...permissions, { resource: "maintenance", action: "manage" }], component: MaintenancePage },
  { id: "maintenance-detail", path: "/maintenance/:recipeId", parent: "maintenance", title: { default: "维护配方详情", translations: { "en-US": "Maintenance recipe" } }, permissions, component: MaintenancePage }
]; }
