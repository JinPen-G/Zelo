/** 目标与研究计划只贡献业务正文；表单、列表、记录布局与真实动作复用底座正式适配。 */
import { useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import { CorePage, UnsavedChangesGuard, useCoreForm, useCorePageHost } from "@rental-os/platform-admin/core";
import { useAdminSession } from "@rental-os/platform-admin/runtime";
import { ActionButton, Alert, Button, ConfirmAction, DataTableText, Form, FormSection, Input, ListFilterBar, ListFilterItem,
  ListSection, QueryState, RecordDetailLayout, RecordDetailStack, RecordFacts, SaveButton, Select, Table } from "@rental-os/platform-admin/ui";
import { CrmAgentGoalReadSchema, CrmAgentGoalPageSchema, CrmAgentGoalHistorySchema, CrmCustomerPageSchema, CrmLeadPageSchema,
  CrmAgentGoalDefinitionSchema, CreateCrmAgentGoalSchema, SaveCrmAgentGoalSchema, SaveCrmAgentPlanSchema, ArchiveCrmAgentGoalSchema,
  type CrmAgentGoal, type CrmAgentGoalDefinition, type CrmAgentSubject } from "@rental-os/crm-core/contracts";
import { AgentGoalFeedback, useAgentGoalOperation, type AgentGoalOperation } from "./agent-goal-operation";
const permissions = [{ resource: "agent", action: "read" }];
const sourceKey = (value: CrmAgentSubject) => value.objectType + ":" + value.id;
const tools = { "crm.customer.context.read": ["客户资料研究", "Customer research"], "crm.lead.context.read": ["线索资料研究", "Lead research"] } as const;
const missingLabels = { subjects: ["研究对象", "Research subjects"], deadline: ["有效截止时间", "Future deadline"], success: ["成功口径", "Success measure"],
  limits: ["完整限额", "Resource limits"], allowed_tools: ["允许工具", "Allowed tools"], stop_conditions: ["停止条件", "Stop conditions"], plan_steps: ["计划步骤", "Plan steps"] } as const;
const limitFields = { steps: ["步骤上限", "Step limit", 1, 32], modelCalls: ["模型调用上限", "Model call limit", 1, 100],
  modelTokens: ["模型 tokens 上限", "Model token limit", 1, 1000000], replans: ["重规划上限", "Replan limit", 0, 10],
  sourceQueries: ["来源查询上限", "Source query limit", 0, 1000], outboundMessages: ["外发消息上限", "Outbound message limit", 0, 1000] } as const;
type Values = { name: string; mode: CrmAgentGoalDefinition["mode"]; objective: string; subjects: string[]; deadline: string;
  successKind?: NonNullable<CrmAgentGoalDefinition["success"]>["kind"]; successTarget?: number | string;
  limits: Record<keyof CrmAgentGoalDefinition["limits"], number | string | null>; allowedTools: CrmAgentGoalDefinition["allowedTools"];
  exclusions: string; stopConditions: string; reason: string };
const lines = (value: string | undefined) => (value ?? "").split(/\r?\n/).map(item => item.trim()).filter(Boolean);
const local = (value: string | null) => { if (!value) return ""; const date = new Date(value); return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 23); };
function Editor({ operation: o, goal, close }: { operation: AgentGoalOperation; goal?: CrmAgentGoal; close: () => void }) {
  const [form] = Form.useForm<Values>(), [search, setSearch] = useState(""), [appliedSearch, setAppliedSearch] = useState("");
  const customersAllowed = o.host.canAccess("crm", [{ resource: "customer", action: "read" }]), leadsAllowed = o.host.canAccess("crm", [{ resource: "lead", action: "read" }]);
  const candidates = useQuery({ queryKey: [...o.queryKey, "agent-goal-subjects", appliedSearch], enabled: o.can("manage"), retry: false,
    gcTime: 0, refetchOnWindowFocus: false, meta: { liveRefresh: false }, queryFn: async () => {
      const rows: Array<{ subject: CrmAgentSubject; label: string }> = [];
      if (customersAllowed) { const page = CrmCustomerPageSchema.parse(await o.request("/customers/query", { method: "post", data: { search: appliedSearch, limit: 30 } }));
        for (const row of page.rows) if (!row.archived && row.ownerId === o.session.user?.id) rows.push({ subject: { objectType: "customer", id: row.id, expectedRevision: row.revision }, label: o.text("客户：", "Customer: ") + row.name }); }
      if (leadsAllowed) { const page = CrmLeadPageSchema.parse(await o.request("/leads/query", { method: "post", data: { scope: "own", search: appliedSearch, limit: 30 } }));
        for (const row of page.rows) if (!row.archived && row.ownerId === o.session.user?.id) rows.push({ subject: { objectType: "lead", id: row.id, expectedRevision: row.revision }, label: o.text("线索：", "Lead: ") + row.name }); }
      return rows;
    } });
  const available = new Map((candidates.error ? [] : candidates.data ?? []).map(item => [sourceKey(item.subject), item]));
  for (const subject of goal?.definition.subjects ?? []) if (!available.has(sourceKey(subject))) available.set(sourceKey(subject), { subject, label: o.text("原选定", "Selected ") + (subject.objectType === "customer" ? o.text("客户", "customer") : o.text("线索", "lead")) });
  const definition = (values: Values) => CrmAgentGoalDefinitionSchema.parse({ name: values.name, mode: values.mode, objective: values.objective,
    subjects: (values.subjects ?? []).map(key => { const item = available.get(key); if (!item) throw Error(o.text("研究对象已变化，请重新选择", "Reselect the current research subjects")); return item.subject; }),
    deadline: values.deadline ? new Date(values.deadline).toISOString() : null,
    success: values.successKind && values.successTarget !== undefined && values.successTarget !== "" ? { kind: values.successKind, target: Number(values.successTarget) } : null,
    limits: Object.fromEntries(Object.keys(limitFields).map(key => { const value = values.limits?.[key as keyof Values["limits"]]; return [key, value === undefined || value === null || value === "" ? null : Number(value)]; })),
    allowedTools: values.allowedTools ?? [], exclusions: lines(values.exclusions), stopConditions: lines(values.stopConditions) });
  const editor = useCoreForm({ form, permissions: [...permissions, { resource: "agent", action: "manage" }], disabled: o.locked || !o.can("manage") || Boolean(candidates.error),
    onSave: values => o.dispatch(goal ? `/agent/goals/${encodeURIComponent(goal.id)}` : "/agent/goals", () => goal ? SaveCrmAgentGoalSchema.parse({ operationId: crypto.randomUUID(),
      expectedRevision: goal.revision, reason: values.reason, definition: definition(values) }) : CreateCrmAgentGoalSchema.parse({ operationId: crypto.randomUUID(), definition: definition(values) }), goal ? "updated" : "created") });
  const disabled = editor.busy || o.locked || !o.can("manage") || Boolean(candidates.error), current = goal?.definition;
  const initial: Values = { name: current?.name ?? "", mode: current?.mode ?? "maintenance", objective: current?.objective ?? "", subjects: current?.subjects.map(sourceKey) ?? [],
    deadline: local(current?.deadline ?? null), successKind: current?.success?.kind, successTarget: current?.success?.target,
    limits: current?.limits ?? { steps: null, modelCalls: null, modelTokens: null, replans: null, sourceQueries: null, outboundMessages: null },
    allowedTools: current?.allowedTools ?? [], exclusions: current?.exclusions.join("\n") ?? "", stopConditions: current?.stopConditions.join("\n") ?? "", reason: "" };
  return <Form form={form} layout="vertical" initialValues={initial} {...editor.formProps}><UnsavedChangesGuard dirty={editor.dirty || Boolean(o.journal.pending)} busy={editor.busy || o.busy} />
    <RecordDetailStack><FormSection title={o.text("业务目标", "Business goal")}>
      <Form.Item name="name" label={o.text("名称", "Name")} rules={[{ required: true }, { max: 100 }]}><Input disabled={disabled} maxLength={100} /></Form.Item>
      <Form.Item name="mode" label={o.text("模式", "Mode")} rules={[{ required: true }]}><Select disabled={disabled} options={[{ value: "acquisition", label: o.text("自动获客", "Acquisition") }, { value: "maintenance", label: o.text("客户维护", "Maintenance") }]} /></Form.Item>
      <Form.Item name="objective" label={o.text("你希望达成什么", "What do you want to achieve?")} rules={[{ required: true }, { max: 4000 }]}><Input.TextArea rows={4} disabled={disabled} maxLength={4000} /></Form.Item>
    </FormSection><FormSection title={o.text("研究范围", "Research scope")}>
      <ListFilterBar><ListFilterItem width="search"><Input value={search} maxLength={160} disabled={o.busy} onChange={event => setSearch(event.target.value)} placeholder={o.text("搜索本人客户或线索", "Search your customers or leads")} /></ListFilterItem>
        <ActionButton label={o.text("查找", "Search")} disabled={o.busy} onAction={async () => { setAppliedSearch(search.trim()); }} /></ListFilterBar>
      <QueryState loading={candidates.isFetching} error={candidates.error} onRetry={() => candidates.refetch()}>{null}</QueryState>
      <Form.Item name="subjects" label={o.text("选定对象", "Selected subjects")} rules={[{ type: "array", max: 20 }]} help={o.text("每类显示最多30个当前获权候选，可搜索。最多选择20个对象。", "Search current authorized candidates; up to 30 per type and 20 selections.")}>
        <Select mode="multiple" disabled={disabled || candidates.isFetching} options={[...available].map(([value, item]) => ({ value, label: item.label }))} />
      </Form.Item><Form.Item name="allowedTools" label={o.text("允许的研究工具", "Allowed research tools")}><Select mode="multiple" disabled={disabled} options={Object.entries(tools).map(([value, label]) => ({ value, label: o.text(label[0], label[1]) }))} /></Form.Item>
      <Form.Item name="exclusions" label={o.text("排除条件（每行一条）", "Exclusions, one per line")}><Input.TextArea rows={2} disabled={disabled} maxLength={1700} /></Form.Item>
    </FormSection><FormSection title={o.text("成功口径与停止边界", "Success and stop conditions")}>
      <Form.Item name="deadline" label={o.text("截止时间（本机时区）", "Deadline in local time")}><Input type="datetime-local" disabled={disabled} /></Form.Item>
      <Form.Item name="successKind" label={o.text("成功口径", "Success measure")}><Select allowClear disabled={disabled} options={[{ value: "leads_admitted", label: o.text("接纳线索", "Leads admitted") },
        { value: "customer_followups", label: o.text("客户跟进", "Customer follow-ups") }, { value: "manual_review", label: o.text("人工复核", "Manual reviews") }]} /></Form.Item>
      <Form.Item name="successTarget" label={o.text("目标数量", "Target count")} dependencies={["successKind"]} rules={[{ validator: (_rule, value: unknown) =>
        form.getFieldValue("successKind") && (value === undefined || value === null || value === "") ? Promise.reject(new Error(o.text("已选择成功口径，请填写目标数量", "Enter a target count for the selected measure"))) : Promise.resolve() }]}>
        <Input type="number" min={1} max={1000} disabled={disabled} /></Form.Item>
      {Object.entries(limitFields).map(([key, label]) => <Form.Item key={key} name={["limits", key]} label={o.text(label[0], label[1])}><Input type="number" min={label[2]} max={label[3]} disabled={disabled} /></Form.Item>)}
      <Form.Item name="stopConditions" label={o.text("停止条件（每行一条）", "Stop conditions, one per line")}><Input.TextArea rows={3} disabled={disabled} maxLength={2500} /></Form.Item>
      {goal && <Form.Item name="reason" label={o.text("修改原因", "Reason for change")} rules={[{ required: true }, { max: 240 }]}><Input disabled={disabled} maxLength={240} /></Form.Item>}
    </FormSection><Alert type="info" title={o.text("保存目标和计划草稿", "Save goal and plan drafts")} description={o.text("缺项可以稍后补充。当前模型规划、批准和执行尚未接通，保存不会获客或发送消息。", "You can fill missing details later. Model planning, approval and execution are unavailable; saving does not discover prospects or send messages.")} />
    <SaveButton form={form} label={o.text("保存目标草稿", "Save goal draft")} disabled={disabled} onSave={editor.submit} />
    <ConfirmAction label={o.text("取消填写", "Cancel editing")} prompt={o.text("放弃尚未保存的修改？", "Discard unsaved changes?")} disabled={editor.busy || o.busy} onConfirm={async () => { form.resetFields(); editor.markClean(); close(); }} />
    </RecordDetailStack></Form>;
}
function Goals() {
  const o = useAgentGoalOperation(), [archived, setArchived] = useState(false), [before, setBefore] = useState<{ id: string; createdAt: string }>();
  const query = useQuery({ queryKey: [...o.queryKey, "agent-goals", archived, before], enabled: o.can("read"), retry: false, gcTime: 0,
    refetchOnWindowFocus: false, meta: { liveRefresh: false }, queryFn: async () => CrmAgentGoalPageSchema.parse(await o.request("/agent/goals/query", { method: "post", data: { includeArchived: archived, before } })) });
  const rows = query.error || !o.can("read") ? [] : query.data?.rows ?? [];
  return <CorePage actions={o.can("manage") ? [{ id: "new-agent-goal", label: o.text("新建目标", "New goal"), kind: "open", emphasis: "primary", open: () => o.open("agent-goal-create") }] : []}>
    <AgentGoalFeedback operation={o} /><ListSection title={o.text("本人 Agent 目标", "My Agent goals")}><ListFilterBar><ListFilterItem><Select value={archived ? "all" : "draft"}
      options={[{ value: "draft", label: o.text("草稿", "Drafts") }, { value: "all", label: o.text("含归档", "Include archived") }]} onChange={value => { setArchived(value === "all"); setBefore(undefined); }} /></ListFilterItem>
      <ActionButton label={o.text("重新读取", "Reload")} onAction={async () => { const result = await query.refetch(); if (result.error) throw result.error; }} /></ListFilterBar>
      <QueryState loading={query.isFetching} error={query.error} onRetry={() => query.refetch()}>
        <Table rowKey={row => row.goal.id} pagination={false} dataSource={rows} columns={[{ title: o.text("目标", "Goal"), render: (_value, row) => <DataTableText primary={row.goal.definition.name} secondary={row.goal.definition.mode === "acquisition" ? o.text("获客", "Acquisition") : o.text("维护", "Maintenance")} /> },
          { title: o.text("状态", "State"), render: (_value, row) => row.goal.state === "archived" ? o.text("已归档", "Archived") : row.missing.length ? o.text("待补充", "Needs details") : o.text("草稿，执行未接通", "Draft; execution unavailable") },
          { title: o.text("修订", "Revision"), render: (_value, row) => row.goal.revision }, { title: o.text("操作", "Actions"), render: (_value, row) => <Button onClick={() => o.open("agent-goal-detail", { goalId: row.goal.id })}>{o.text("查看", "View")}</Button> }]} />
      </QueryState><RecordDetailStack><Button disabled={!before} onClick={() => setBefore(undefined)}>{o.text("回到首批", "First page")}</Button>
        <Button disabled={Boolean(query.error) || !query.data?.next} onClick={() => setBefore(query.data!.next!)}>{o.text("下一批", "Next page")}</Button></RecordDetailStack>
    </ListSection></CorePage>;
}
function Detail({ id }: { id: string }) {
  const o = useAgentGoalOperation(id), [editing, setEditing] = useState(false);
  const query = useQuery({ queryKey: [...o.queryKey, "agent-goal", id], enabled: o.can("read"), retry: false, gcTime: 0, refetchOnWindowFocus: false,
    meta: { liveRefresh: false }, queryFn: async () => CrmAgentGoalReadSchema.parse(await o.request(`/agent/goals/${encodeURIComponent(id)}`)) });
  const current = query.error || !o.can("read") || o.confirmed ? undefined : query.data;
  const history = useQuery({ queryKey: [...o.queryKey, "agent-goal-history", id, current?.goal.revision], enabled: Boolean(current), retry: false, gcTime: 0,
    refetchOnWindowFocus: false, meta: { liveRefresh: false }, queryFn: async () => CrmAgentGoalHistorySchema.parse(await o.request(`/agent/goals/${encodeURIComponent(id)}/history`, { method: "post", data: {} })) });
  const reload = async () => { const result = await query.refetch(); if (result.error) throw result.error; o.reset(); setEditing(false); };
  return <CorePage><AgentGoalFeedback operation={o} />{o.confirmed && <ActionButton label={o.text("读取最新目标", "Read current goal")} disabled={o.busy} onAction={reload} />}
    <QueryState loading={query.isFetching} error={query.error} onRetry={reload}>{current && <RecordDetailLayout title={current.goal.definition.name} onBack={() => o.open("agent-goals")}><RecordDetailStack>
      <RecordFacts items={[{ key: "name", label: o.text("名称", "Name"), value: current.goal.definition.name }, { key: "mode", label: o.text("模式", "Mode"), value: current.goal.definition.mode === "acquisition" ? o.text("获客", "Acquisition") : o.text("维护", "Maintenance") },
        { key: "state", label: o.text("状态", "State"), value: current.goal.state === "archived" ? o.text("已归档", "Archived") : o.text("草稿", "Draft") }, { key: "revision", label: o.text("修订", "Revision"), value: current.goal.revision },
        { key: "objective", label: o.text("目标", "Objective"), value: current.goal.definition.objective }, { key: "deadline", label: o.text("截止时间", "Deadline"), value: current.goal.definition.deadline ? new Date(current.goal.definition.deadline).toLocaleString(o.locale) : o.text("待补充", "Missing") }]} />
      <Alert type="info" title={o.text("模型规划与执行尚未接通", "Model planning and execution are unavailable")} description={current.missing.length ? o.text("仍需补充：", "Missing: ") + current.missing.map(key => o.text(missingLabels[key][0], missingLabels[key][1])).join("、") : o.text("目标边界已填写，仍须后续接通模型、批准及真实执行。", "Goal details are filled; model, approval and execution still need integration.")} />
      {editing ? <Editor operation={o} goal={current.goal} close={() => setEditing(false)} /> : current.goal.state === "draft" && o.can("manage") && <Button disabled={o.locked} onClick={() => setEditing(true)}>{o.text("编辑目标", "Edit goal")}</Button>}
      {!editing && current.goal.state === "draft" && o.can("manage") && <RecordDetailStack><ConfirmAction label={o.text("保存研究计划草稿", "Save research plan draft")} disabled={o.locked || !current.goal.definition.subjects.length
        || current.goal.definition.subjects.length > (current.goal.definition.limits.steps ?? 0) || current.goal.definition.subjects.some(subject => !current.goal.definition.allowedTools.includes(subject.objectType === "customer" ? "crm.customer.context.read" : "crm.lead.context.read"))}
        prompt={o.text("为选定对象保存资料研究步骤？仅保存候选，不调用工具或模型。", "Save research steps for selected subjects? This stores a draft without invoking tools or models.")}
        onConfirm={() => o.dispatch(`/agent/goals/${encodeURIComponent(id)}/plan`, () => SaveCrmAgentPlanSchema.parse({ operationId: crypto.randomUUID(), expectedRevision: current.goal.revision, reason: "本人确认的研究计划草稿",
          steps: current.goal.definition.subjects.map((subject, index) => ({ id: `research_${index + 1}`, subject, toolCode: subject.objectType === "customer" ? "crm.customer.context.read" : "crm.lead.context.read", dependsOn: [], reason: "读取目标明确选择的当前资料" })) }), "plan_saved")} />
        <ConfirmAction label={o.text("归档草稿", "Archive draft")} tone="danger" disabled={o.locked} prompt={o.text("归档这个未执行目标，并保留原版本和收据？", "Archive this unexecuted goal and retain its versions and receipts?")}
          onConfirm={() => o.dispatch(`/agent/goals/${encodeURIComponent(id)}/archive`, () => ArchiveCrmAgentGoalSchema.parse({ operationId: crypto.randomUUID(), expectedRevision: current.goal.revision, reason: "本人明确归档未执行目标" }), "archived")} />
      </RecordDetailStack>}
      {current.goal.plan && <ListSection title={o.text("候选研究计划", "Draft research plan")}><Table rowKey="id" pagination={false} dataSource={current.goal.plan.steps} columns={[{ title: o.text("步骤", "Step"), dataIndex: "id" },
        { title: o.text("工具", "Tool"), render: (_value, row) => o.text(tools[row.toolCode][0], tools[row.toolCode][1]) }, { title: o.text("依据", "Reason"), dataIndex: "reason" }]} /></ListSection>}
      <ListSection title={o.text("版本历史", "Version history")}><QueryState loading={history.isFetching} error={history.error} onRetry={() => history.refetch()}>
        <Table rowKey="revision" pagination={false} dataSource={history.error ? [] : history.data?.rows ?? []} columns={[{ title: o.text("修订", "Revision"), dataIndex: "revision" },
          { title: o.text("动作", "Action"), render: (_value, row) => ({ created: o.text("新建目标", "Created"), updated: o.text("修改目标", "Updated"), plan_saved: o.text("保存计划草稿", "Plan draft saved"), archived: o.text("归档草稿", "Archived") })[row.action] },
          { title: o.text("计划版本", "Plan version"), dataIndex: "planVersion" }, { title: o.text("记录时间", "Recorded at"), render: (_value, row) => new Date(row.at).toLocaleString(o.locale) }]} />
      </QueryState></ListSection>
    </RecordDetailStack></RecordDetailLayout>}</QueryState></CorePage>;
}
function Create() { const o = useAgentGoalOperation(); return <CorePage><AgentGoalFeedback operation={o} />{o.can("manage") && !o.confirmed && <Editor operation={o} close={() => o.open("agent-goals")} />}</CorePage>; }
function GoalPage() {
  const host = useCorePageHost(), session = useAdminSession(), id = host.params?.goalId;
  const key = JSON.stringify([host.lifetimeKey, session.tenant?.tenantId, session.user?.id, host.page.definition.id, id]);
  return host.page.definition.id === "agent-goal-create" ? <Create key={key} /> : id ? <Detail key={key} id={id} /> : <Goals key={key} />;
}
export function crmAgentGoalPages(): CoreAdminContribution<ComponentType>["pages"] {
  return [{ id: "agent-goals", path: "/agent/goals", title: { default: "CRM Agent目标", translations: { "en-US": "CRM Agent goals" } }, menu: { order: 90 }, permissions, component: GoalPage },
    { id: "agent-goal-create", path: "/agent/goals/new", parent: "agent-goals", title: { default: "新建目标", translations: { "en-US": "New goal" } }, permissions: [...permissions, { resource: "agent", action: "manage" }], component: GoalPage },
    { id: "agent-goal-detail", path: "/agent/goals/:goalId", parent: "agent-goals", title: { default: "Agent目标", translations: { "en-US": "Agent goal" } }, permissions, component: GoalPage }];
}
