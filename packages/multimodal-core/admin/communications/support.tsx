/** 客服列表、详情与办理表单沿公共页面。所有动作等待原API结果，未知只核原操作号。 */
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import dayjs, { type Dayjs } from "dayjs";
import { Alert, CorePage, CoreList, Form, Input, Select, QueryState, UnsavedChangesGuard, useCoreForm, useCoreRequest, type CoreAdminPageAction } from "@rental-os/platform-admin/core";
import { Button, DataTableStatus, DataTableText, DatePicker, FormSection, ListSection, RecordDetailLayout, RecordDetailStack, RecordFacts, Table } from "@rental-os/platform-admin/ui";
import { AdminAttachmentField, useOriginalAttachmentConnection, type AttachmentActivity } from "../attachments";
import { supportReplyDraftAction } from "./drafts";
import { EnterprisePage } from "../../src/contracts";
import { CreateSupportCase, SupportAction, SupportCase, SupportDetail, SupportPage } from "../../src/communications/contracts";
import { CARRIER_WEBHOOK_SUPPORT_PENDING } from "../../src/integrations/carrier-logistics/webhook-support-contracts";
import { actionLabels, at, CommunicationFeedback, destination, options, permit, supportCategories, supportStates, useCommunicationNavigation, useCommunicationOperation } from "./shared";
const state = (value: SupportCase["state"]) => <DataTableStatus tone={value === "closed" || value === "resolved" ? "success" : value === "open" ? "warning" : "neutral"}>{supportStates[value]}</DataTableStatus>;
export function SupportListPage() {
  const { request, queryKey } = useCoreRequest(), { navigate } = useCommunicationNavigation();
  const [offset, setOffset] = useState(0), [limit, setLimit] = useState(20), [search, setSearch] = useState(""), [filter, setFilter] = useState<string>(), [category, setCategory] = useState<string>();
  const key = [...queryKey, "support", offset, limit, search, filter, category];
  const query = useQuery({ queryKey: key, queryFn: async ({ signal }) => SupportPage.parse(await request("/support-pages", { params: { offset, limit, search, state: filter, category }, signal })) });
  return <CorePage actions={[{ id: "create", kind: "navigate", label: "发起咨询或投诉", emphasis: "primary", permissions: permit("support:create"), to: destination("support-create") }]}>
    <CoreList<SupportCase> query={query} queryKey={key} rowKey="id" pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }}
      controls={<><Input value={search} allowClear placeholder="搜索工单标题" onChange={event => { setSearch(event.target.value); setOffset(0); }} />
        <Select value={filter} allowClear placeholder="全部状态" options={options(supportStates)} onChange={value => { setFilter(value); setOffset(0); }} />
        <Select value={category} allowClear placeholder="全部类别" options={options(supportCategories)} onChange={value => { setCategory(value); setOffset(0); }} /></>}
      columns={[{ title: "工单", key: "title", render: (_, value) => <DataTableText primary={value.title} secondary={`${supportCategories[value.category]} · ${value.severity === "serious" ? "严重" : "普通"}`} /> },
        { title: "办理状态", dataIndex: "state", render: state }, { title: "响应期限", dataIndex: "dueAt", render: at },
        { title: "最近办理", dataIndex: "updatedAt", render: at }, { title: "操作", key: "actions", render: (_, value) => <Button onClick={() => navigate("support-detail", { recordId: value.id })}>查看工单</Button> }]} />
  </CorePage>;
}
function EnterpriseChoice({ value, onChange, disabled }: { value?: string | null; onChange?(value: string | null): void; disabled?: boolean }) {
  const { request, queryKey } = useCoreRequest(), [search, setSearch] = useState("");
  const query = useQuery({ queryKey: [...queryKey, "support-enterprises", search], queryFn: async ({ signal }) => EnterprisePage.parse(await request("/enterprise-pages", { params: { offset: 0, limit: 50, search }, signal })) });
  return <><Select value={value ?? "public"} disabled={disabled || query.isFetching || Boolean(query.error)} showSearch filterOption={false} onSearch={setSearch}
    options={[{ value: "public", label: "公共运营受理" }, ...(query.data?.rows ?? []).map(row => ({ value: row.id, label: row.legalName }))]} onChange={id => onChange?.(id === "public" ? null : id)} />
    {query.error && <Alert type="error" title="责任企业读取失败" />}</>;
}
export function SupportCreatePage() {
  const [form] = Form.useForm<Record<string, unknown>>(), operation = useCommunicationOperation();
  const editor = useCoreForm({ form, permissions: permit("support:create"), disabled: !operation.ready || operation.busy || operation.unknown || Boolean(operation.receipt),
    onSave: values => { const body = CreateSupportCase.parse({ ...values, customerId: null, source: null, operationId: crypto.randomUUID() }); return operation.execute("/support", body); } });
  const disabled = !operation.ready || editor.busy || operation.busy || operation.unknown || Boolean(operation.receipt);
  const actions: CoreAdminPageAction<Record<string, unknown>>[] = [{ id: "back", kind: "navigate", label: "返回客服", to: destination("support"), slot: "navigation" }];
  if (operation.unknown) actions.push({ id: "reconcile", kind: "command", label: "核对原提交", execute: async () => { const result = await operation.reconcile(); editor.markClean(); return result; } });
  else if (operation.receipt) actions.push({ id: "result", kind: "navigate", label: "查看工单", to: destination("support-detail", { recordId: operation.receipt.communications.id }), emphasis: "primary" });
  else actions.push({ id: "save", kind: "save", label: "提交工单", emphasis: "primary", form, onSave: editor.submit, disabled });
  return <CorePage actions={actions}><CommunicationFeedback operation={operation} /><UnsavedChangesGuard dirty={editor.dirty || operation.unknown} busy={editor.busy || operation.busy} />
    <Form form={form} layout="vertical" disabled={disabled} {...editor.formProps} initialValues={{ enterpriseId: null, category: "consultation", severity: "ordinary" }}>
      <FormSection title="咨询或投诉内容"><Form.Item name="enterpriseId" label="责任范围"><EnterpriseChoice disabled={disabled} /></Form.Item>
        <Form.Item name="category" label="工单类别" rules={[{ required: true }]}><Select options={options(supportCategories)} /></Form.Item>
        <Form.Item name="severity" label="严重程度" rules={[{ required: true }]}><Select options={options({ ordinary: "普通", serious: "严重" })} /></Form.Item>
        <Form.Item name="title" label="标题" rules={[{ required: true }]}><Input maxLength={160} /></Form.Item>
        <Form.Item name="description" label="问题描述与依据" rules={[{ required: true }]}><Input.TextArea maxLength={2000} /></Form.Item>
      </FormSection>
    </Form>
  </CorePage>;
}
function SupportCaseAttachments({ caseId, readOnly, disabled, onSelect, onActivityChange }: {
  caseId: string; readOnly?: boolean; disabled?: boolean;
  onSelect?: Parameters<typeof AdminAttachmentField>[0]["onSelect"];
  onActivityChange: (activity: AttachmentActivity) => void;
}) {
  const target = { scene: "support_case" as const, id: caseId };
  const connection = useOriginalAttachmentConnection(target);
  return <AdminAttachmentField title="工单原证据附件" locator={{ target }} connection={connection} readOnly={readOnly} disabled={disabled}
    onSelect={onSelect} onActivityChange={onActivityChange} />;
}
function SupportEditor({ value, action, own, attachmentsAvailable, onClose }: {
  value: SupportCase; action: keyof typeof actionLabels; own: boolean; attachmentsAvailable: boolean; onClose(): void;
}) {
  const [form] = Form.useForm<Record<string, unknown>>(), operation = useCommunicationOperation(value.id);
  const [attachments, setAttachments] = useState<string[]>([]), [attachmentActivity, setAttachmentActivity] = useState<AttachmentActivity>({ dirty: false, busy: false });
  const editor = useCoreForm({ form, disabled: !operation.ready || operation.busy || operation.unknown || Boolean(operation.receipt) || attachmentActivity.busy, onSave: values => {
    const body = SupportAction.parse({ text: values.text, evidence: values.evidence, visibility: "shared", attachments: attachmentsAvailable ? attachments : [],
      operationId: crypto.randomUUID(), expectedRevision: value.revision, action,
      ...(action === "assign" ? { enterpriseId: values.enterpriseId ?? null, assignedUserId: values.assignedUserId || null,
        dueAt: values.dueAt ? (values.dueAt as Dayjs).toISOString() : null } : {}),
      ...(action === "follow_up" ? { occurredAt: values.occurredAt ? (values.occurredAt as Dayjs).toISOString() : undefined, phoneOutcome: values.phoneOutcome } : {}) });
    const endpoint = action === "assign" ? "assignment" : action === "accept_assignment" || action === "reject_assignment" ? "assignment-decision" : own ? "responses" : "actions";
    return operation.execute(`/support/${value.id}/${endpoint}`, body);
  } });
  const disabled = !operation.ready || editor.busy || operation.busy || operation.unknown || Boolean(operation.receipt) || attachmentActivity.busy;
  const actions: CoreAdminPageAction<Record<string, unknown>>[] = [{ id: "cancel", kind: "command", label: operation.receipt ? "返回工单" : "取消",
    execute: async () => { editor.markClean(); onClose(); }, confirmation: editor.dirty || attachmentActivity.dirty || attachments.length > 0 ? "放弃尚未提交的办理内容？" : undefined,
    disabled: operation.unknown || operation.busy || editor.busy || attachmentActivity.busy }];
  if (operation.unknown) actions.push({ id: "reconcile", kind: "command", label: "核对原提交", execute: async () => { const result = await operation.reconcile(); editor.markClean(); return result; } });
  else if (!operation.receipt) actions.push({ id: "save", kind: "save", label: actionLabels[action], emphasis: "primary", form, onSave: editor.submit, disabled });
  return <CorePage title={actionLabels[action]} actions={actions}><CommunicationFeedback operation={operation} /><UnsavedChangesGuard dirty={editor.dirty || attachmentActivity.dirty || attachments.length > 0 || operation.unknown} busy={editor.busy || operation.busy || attachmentActivity.busy} />
    <Form form={form} layout="vertical" disabled={disabled} {...editor.formProps} initialValues={{ visibility: "shared", enterpriseId: value.enterpriseId,
      assignedUserId: value.assignedUserId, dueAt: value.dueAt ? dayjs(value.dueAt) : null, attachments: [] }}>
      <FormSection title="办理内容"><Form.Item name="text" label={action === "follow_up" ? "实际回访内容" : "办理说明"} rules={[{ required: true }]}><Input.TextArea maxLength={2000} /></Form.Item>
        <Form.Item name="evidence" label="办理依据" rules={[{ required: true }]}><Input.TextArea maxLength={2000} /></Form.Item>
        {action === "assign" && <><Form.Item name="enterpriseId" label="责任企业"><EnterpriseChoice disabled={disabled} /></Form.Item>
          <Form.Item name="assignedUserId" label="指定客服账号ID" extra="留空时由责任范围人员受理。"><Input maxLength={191} /></Form.Item>
          <Form.Item name="dueAt" label="响应期限"><DatePicker showTime /></Form.Item></>}
        {action === "follow_up" && <><Form.Item name="occurredAt" label="实际电话时间" rules={[{ required: true }]}><DatePicker showTime /></Form.Item>
          <Form.Item name="phoneOutcome" label="电话结果" rules={[{ required: true }]}><Select options={options({ reached: "已接通", unreachable: "未接通" })} /></Form.Item></>}
      </FormSection>
    </Form>
    {attachmentsAvailable && <>
      {attachments.length > 0 && <ListSection title={`已选入本次办理附件（${attachments.length}/10）`}>
        <RecordFacts items={attachments.map((fileId, idx) => ({ key: fileId, label: `附件 ${idx + 1}`, value: fileId }))} />
        <Button disabled={disabled} onClick={() => setAttachments([])}>清空本次已选附件</Button>
      </ListSection>}
      <SupportCaseAttachments caseId={value.id} disabled={disabled} onActivityChange={setAttachmentActivity} onSelect={async proof => {
        setAttachments(prev => prev.includes(proof.fileId) || prev.length >= 10 ? prev : [...prev, proof.fileId]);
      }} />
    </>}
  </CorePage>;
}
export function SupportDetailPage() {
  const { params, navigate, can } = useCommunicationNavigation(), { request, queryKey } = useCoreRequest(), [action, setAction] = useState<keyof typeof actionLabels>();
  useEffect(() => setAction(undefined), [params.recordId]);
  const query = useQuery({ queryKey: [...queryKey, "support-detail", params.recordId], queryFn: async ({ signal }) => SupportDetail.parse(await request(`/support/${params.recordId}`, { signal })) });
  const value = query.error ? undefined : query.data?.value;
  const own = query.data?.access === "requester";
  const actions: CoreAdminPageAction<unknown>[] = [{ id: "back", kind: "navigate", label: "返回客服", slot: "navigation", to: destination("support") },
    { id: "refresh", kind: "command", label: "刷新", intent: "refresh", slot: "tools", disabled: Boolean(action), execute: () => query.refetch({ throwOnError: true }) }];
  if (value && !own && !action && query.data?.access === "staff" && can("support:manage")) actions.push(supportReplyDraftAction(value.id));
  if (value && !action) for (const [id, label] of Object.entries(actionLabels) as Array<[keyof typeof actionLabels, string]>) {
    const decision = id === "accept_assignment" || id === "reject_assignment";
    if (decision && !query.data?.assignmentDecisionAllowed || query.data?.access === "handoff" && !decision || query.data?.access === "supervisor") continue;
    if (own && !["reply", "close", "reopen"].includes(id) || !own && !value.governance && ["close", "reopen"].includes(id)) continue;
    const permission = id === "assign" ? "support:assign" : own ? "support:create" : "support:manage";
    if (!can(permission) || value.state === "closed" && id !== "reopen" || value.category !== "suggestion" && id.includes("suggestion")) continue;
    actions.push({ id, label, kind: "open", disabled: query.isFetching || id === "close" && query.data?.closure.status !== "ready"
      || id === "resolve" && Boolean(value.pendingAssignment), open: () => setAction(id) });
  }
  return <RecordDetailLayout title={value?.title ?? "客服工单"} onBack={() => navigate("support")} status={value && state(value.state)}
    header={<CorePage actions={actions}>{null}</CorePage>} facts={value ? [{ key: "category", label: "类别", value: supportCategories[value.category] }, { key: "revision", label: "修订", value: value.revision }] : undefined}>
    <QueryState loading={query.isPending} error={query.error} onRetry={() => query.refetch({ throwOnError: true })}>{value && <RecordDetailStack>
      {query.data?.overdue && <Alert type="warning" title="已超过约定响应期限" />}
      {value.pendingAssignment && <Alert type="info" title="转交待接手，原责任方继续跟进"
        description={`目标：${value.pendingAssignment.assignedUserId ?? "目标责任范围人员"}；拟定响应期限：${at(value.pendingAssignment.dueAt)}。确认接手前不改变当前责任和期限。`} />}
      {query.data?.followUpStatus === "pending" && <Alert type="warning" title="电话回访待跟进" description="尚未登记有效接通结果，请继续联系并记录实际结果后再关闭。" />}
      {value.state === "resolved" && query.data?.closure.status !== "ready" && <Alert type="warning" title="关闭前待核实"
        description={query.data?.closure.reasons.map(reason => ({ resolution_required: "待登记处理结论", assignment_pending: "待确认接手", follow_up_pending: "待回访接通",
          business_dispute: "关联账单仍有争议", refund_pending: "关联退款未完成", business_unavailable: "关联业务当前结果尚不可核实" })[reason]).join("；")} />}
      <ListSection title="诉求与处理"><RecordFacts items={[{ key: "description", label: "诉求", value: value.description === CARRIER_WEBHOOK_SUPPORT_PENDING
        ? "原承运接口投递待核对，办理依据已关联原工单，请继续补证及处理。" : value.description, wide: true },
        ...(value.source ? [{ key: "source", label: "关联对象", value: `${({ order: "运输订单", service: "服务", statement: "费用对账单" })[value.source.kind]} · ${value.source.id}` }] : []),
        { key: "severity", label: "严重程度", value: value.severity === "serious" ? "严重" : "普通" }, { key: "due", label: "响应期限", value: at(value.dueAt) },
        { key: "owner", label: "责任人", value: value.assignedUserId ?? "责任范围受理" }, { key: "result", label: "处理结果", value: value.resolution ?? "尚未登记", wide: true }]} /></ListSection>
      {query.data?.governance && <ListSection title="治理处理材料"><RecordFacts items={[
        { key: "requirement", label: "处理要求", value: query.data.governance.requirement, wide: true },
        { key: "evidence", label: "原依据", value: query.data.governance.evidence, wide: true }
      ]} />{query.data.governance.sources.map(source => <RecordFacts key={`${source.enterpriseId}:${source.dataset}:${source.id}`} items={[
        { key: "record", label: "原材料", value: source.id }, { key: "version", label: "提交时修订", value: source.revision ?? "未提供" },
        ...source.fields.map(field => ({ key: field.code, label: ({ name: "名称", business_kind: "业务类型", business_id: "原业务", currency: "币种", amount: "原记录金额", net: "未税金额", tax: "税额", due_at: "期限", occurred_at: "发生时间", created_at: "创建时间", relationship: "关系", mode: "运输方式", item_count: "明细数" } as Record<string, string>)[field.code] ?? field.code,
          value: field.value ?? "未提供" }))
      ]} />)}</ListSection>}
      <ListSection title="沟通与回访"><Table rowKey="id" pagination={false} dataSource={query.data?.entries ?? []} columns={[
        { title: "办理记录", key: "text", render: (_, entry) => <DataTableText primary={entry.text} secondary={entry.evidence} /> },
        { title: "附件", key: "attachments", render: (_, entry) => entry.attachments.length ? entry.attachments.join("、") : "—" },
        { title: "实际发生", dataIndex: "occurredAt", render: at }, { title: "登记时间", dataIndex: "recordedAt", render: at },
        { title: "回访结果", dataIndex: "phoneOutcome", render: result => result === "reached" ? "已接通" : result === "unreachable" ? "未接通" : "—" }
      ]} /></ListSection>
      {!action && query.data?.attachmentsStatus === "available" && <SupportCaseAttachments caseId={value.id} readOnly onActivityChange={() => undefined} />}
      {action && <SupportEditor key={`${value.id}:${action}`} value={value} action={action} own={own} attachmentsAvailable={query.data?.attachmentsStatus === "available"} onClose={() => { setAction(undefined); void query.refetch(); }} />}
    </RecordDetailStack>}</QueryState>
  </RecordDetailLayout>;
}
