/** 当前会话范围内的显式关联、冲突处理和每步原结果。身份变化丢弃页面状态，保留隔离的原操作标识。 */
import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router-dom";
import type { CollaborationMapping, CollaborationReference, CollaborationRun } from "@rental-os/core-contracts/collaboration";
import { useLocale } from "../../app/locale";
import { PageHeading, QueryState, resolveAdminBrandName } from "../../shell";
import { ActionButton, Alert, Button, DataTableStatus, Form, Input, ListSection, RecordFacts, Result, SaveButton, Select, Switch, Table, Tabs } from "../../components/ui";
import { useAdminRuntime, useAdminSession } from "../../runtime";
import { COLLABORATION_PAGE_PATH, canManageCollaboration, useCollaborationApi } from "./client";
import styles from "./Collaboration.module.css";

function useText() { const { locale } = useLocale(); return (zh: string, en: string) => locale === "en-US" ? en : zh; }
function useCommand() {
  const runtime = useAdminRuntime(), epoch = runtime.currentSessionEpoch(), text = useText();
  const pending = useRef<Promise<unknown> | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<string>();
  const current = () => runtime.currentSessionEpoch() === epoch && runtime.getSession().sessionVerified && canManageCollaboration(runtime.getSession().user);
  const run = <T,>(action: () => Promise<T>, accept?: (value: T) => void | Promise<void>) => {
    if (pending.current) return pending.current;
    if (!current()) return Promise.reject(new Error("session_changed"));
    setBusy(true); setError(undefined);
    const request = action().then(async value => { if (current()) await accept?.(value); return value; })
      .catch(error => { if (current()) setError(text("请求未完成。读取原记录核对后继续。", "The request did not finish. Read the original record before continuing.")); throw error; })
      .finally(() => { pending.current = null; if (current()) setBusy(false); });
    pending.current = request; return request;
  };
  return { busy, error, run };
}
function State({ value }: { value: string }) {
  const text = useText(); const labels: Record<string, [string, string]> = {
    waiting_mapping: ["待建立关联", "Needs a mapping"], mapping_conflict: ["关联冲突", "Mapping conflict"], linked: ["已关联", "Linked"],
    mapping_changed: ["映射已变化", "Mapping changed"], stopped: ["已停止", "Stopped"], unknown: ["原结果待核", "Outcome unknown"],
    success: ["已成功", "Succeeded"], succeeded: ["全部完成", "Completed"], partial: ["部分完成", "Partially completed"], pending: ["待处理", "Pending"],
    manual: ["待人工处理", "Needs attention"], not_started: ["尚未开始", "Not started"], denied: ["权限已拒绝", "Denied"], failed: ["确定失败", "Failed"],
    queued: ["等待执行", "Queued"], running: ["处理中", "Running"], waiting_approval: ["等待原批准", "Awaiting approval"], cancelled: ["已取消", "Cancelled"] };
  return <DataTableStatus tone={value === "success" || value === "succeeded" ? "success" : ["unknown", "partial", "mapping_conflict"].includes(value) ? "warning" : "neutral"}>
    {labels[value] ? text(...labels[value]) : value}</DataTableStatus>;
}
type MappingFields = { definition: string; sourceId: string; sourceRevision: string; sourceContainer?: string;
  targetId: string; targetRevision: string; targetContainer?: string; active: boolean; reason: string };
function MappingPanel() {
  const api = useCollaborationApi(), runtime = useAdminRuntime(), text = useText(), command = useCommand();
  const catalog = useQuery({ queryKey: ["collaboration", runtime.currentSessionEpoch(), "catalog"], queryFn: ({ signal }) => api.catalog(signal) });
  const [form] = Form.useForm<MappingFields>(), [rows, setRows] = useState<CollaborationMapping[]>([]), [editing, setEditing] = useState<CollaborationMapping>();
  const [history, setHistory] = useState<CollaborationMapping[]>([]), [message, setMessage] = useState<string>();
  const scope = runtime.getSession(), operationScope = JSON.stringify([scope.tenant?.tenantId, scope.user?.id, "collaboration-mapping"]);
  const operationKey = `zelo:${operationScope}`;
  const [unknown, setUnknown] = useState(() => { try { return localStorage.getItem(operationKey) !== null; } catch { return true; } });
  const choices = catalog.data?.definitions ?? [], required = [{ required: true }];
  const references = (values: MappingFields) => {
    const definition = choices.find(value => `${value.id}@${value.version}` === values.definition), tenantId = scope.user?.tenantId;
    if (!definition || !tenantId) throw new Error("definition_unavailable");
    const source: CollaborationReference = { tenantId, coreId: definition.source.coreId, objectType: definition.source.objectType,
      objectId: values.sourceId, revision: values.sourceRevision, ...(definition.source.containerType && values.sourceContainer
        ? { container: { type: definition.source.containerType, id: values.sourceContainer } } : {}) };
    return { definition, source, target: { tenantId, coreId: definition.target.coreId, objectType: definition.target.objectType,
      objectId: values.targetId, revision: values.targetRevision, ...(definition.target.containerType && values.targetContainer
        ? { container: { type: definition.target.containerType, id: values.targetContainer } } : {}) } satisfies CollaborationReference };
  };
  const query = async () => {
    const values = await form.validateFields(["definition", "sourceId", "sourceRevision"]), { source, definition } = references(values);
    return api.mappings({ source, definitionId: definition.id, definitionVersion: definition.version });
  };
  const accept = (mapping: CollaborationMapping) => { setEditing(mapping); setRows(old => [mapping, ...old.filter(item => item.id !== mapping.id)]);
    localStorage.removeItem(operationKey); setUnknown(false); setMessage(text("关联已保存。既有协作继续保留原目标与版本。", "Mapping saved. Existing collaborations retain their original target and version.")); };
  const save = async (values: MappingFields) => command.run(async () => {
    if (!navigator.locks) throw new Error("mapping_operation_lock_unavailable");
    return navigator.locks.request(operationKey, { mode: "exclusive" }, async () => {
      if (localStorage.getItem(operationKey)) throw new Error("original_operation_pending");
      const { source, target, definition } = references(values), operationId = crypto.randomUUID();
      localStorage.setItem(operationKey, operationId); setUnknown(true);
      return api.save({ operationId, id: editing?.id, expectedRevision: editing?.revision ?? 0, definitionId: definition.id,
        definitionVersion: definition.version, source, target, active: values.active, reason: values.reason });
    });
  }, accept);
  const edit = (row: CollaborationMapping) => { setEditing(row); setHistory([]); form.setFieldsValue({ definition: `${row.definitionId}@${row.definitionVersion}`,
    sourceId: row.source.objectId, sourceRevision: row.source.revision, sourceContainer: row.source.container?.id,
    targetId: row.target.objectId, targetRevision: row.target.revision, targetContainer: row.target.container?.id, active: row.active, reason: "" }); };
  return <div className={styles.stack}><QueryState loading={catalog.isPending} error={catalog.error} onRetry={() => catalog.refetch()}>
    {choices.length === 0 ? <Alert type="info" title={text("尚无同时可用的协作Core", "No authorized Core pair is available")}
      description={text("安装双方Core并完成成员授权后，这里显示正式协作。", "Install both Cores and grant membership to see their registered collaborations.")} /> : <>
      <Alert type="info" title={text("明确选择双方对象", "Choose both objects explicitly")}
        description={text("姓名、电话或邮箱不会自动建立客户或关系。填写原对象编号和当前版本。", "Names, phone numbers and email addresses never create customers or mappings automatically. Use original IDs and current revisions.")} />
      {command.error && <Alert type="error" title={command.error} />}{message && <Alert type="success" title={message} />}
      {unknown && <Alert type="warning" title={text("关联请求结果待核，已保留原操作编号", "The original mapping request needs verification")}
        description={<ActionButton label={text("核对原结果", "Read original result")} disabled={command.busy} onAction={() => command.run(async () => {
          const id = localStorage.getItem(operationKey); if (!id) throw new Error("original_operation_unavailable"); return api.receipt(id);
        }, value => { if (value.state === "recorded" && value.mapping) accept(value.mapping); else setMessage(text("原结果仍未知，请保留当前操作。", "The original result is still unknown. Keep this operation.")); })} />} />}
      <Form form={form} layout="vertical" initialValues={{ active: true }} disabled={command.busy}
        onFinish={values => { if (!unknown) void save(values).catch(() => undefined); }}>
        <div className={styles.fields}><Form.Item name="definition" label={text("协作", "Collaboration")} rules={required}><Select disabled={Boolean(editing)}
          options={choices.map(value => ({ label: `${value.title} · v${value.version}`, value: `${value.id}@${value.version}` }))} /></Form.Item>
          <Form.Item name="sourceId" label={text("来源对象编号", "Source object ID")} rules={required}><Input disabled={Boolean(editing)} /></Form.Item>
          <Form.Item name="sourceRevision" label={text("来源当前版本", "Current source revision")} rules={required}><Input /></Form.Item>
          <Form.Item name="sourceContainer" label={text("来源经营空间（适用时）", "Source workspace (when applicable)")}><Input disabled={Boolean(editing)} /></Form.Item>
          <Form.Item name="targetId" label={text("目标客户编号", "Target customer ID")} rules={required}><Input /></Form.Item>
          <Form.Item name="targetRevision" label={text("目标当前版本", "Current target revision")} rules={required}><Input /></Form.Item>
          <Form.Item name="targetContainer" label={text("目标范围（适用时）", "Target scope (when applicable)")}><Input /></Form.Item></div>
        <Form.Item name="reason" label={text("建立或修正原因", "Reason for this mapping change")} rules={required}><Input maxLength={300} /></Form.Item>
        <Form.Item name="active" label={text("允许后续协作采用", "Allow future collaborations")} valuePropName="checked"><Switch /></Form.Item>
        <div className={styles.actions}><SaveButton form={form} disabled={unknown || command.busy} onSave={save} label={text("保存显式关联", "Save mapping")} />
          <ActionButton variant="secondary" label={text("读取此来源关联", "Read source mappings")} onAction={() => command.run(query, value => {
            setRows(value.rows); setMessage(value.conflict ? text("同一来源有多个有效关联，须先修正或停用多余关系。", "Multiple active mappings exist. Correct or disable the extra mappings first.") : undefined); })} />
          <Button disabled={unknown} onClick={() => { setEditing(undefined); form.resetFields(); setHistory([]); }}>{text("建立另一条关联", "New mapping")}</Button></div>
      </Form>
      <ListSection title={text("显式关联", "Mappings")}><Table<CollaborationMapping> rowKey="id" dataSource={rows} pagination={false} columns={[
        { title: text("来源", "Source"), render: (_, row) => `${row.source.objectId} · ${row.source.revision}` },
        { title: text("目标", "Target"), render: (_, row) => `${row.target.objectId} · ${row.target.revision}` },
        { title: text("版本 / 状态", "Revision / state"), render: (_, row) => `${row.revision} · ${row.active ? text("有效", "Active") : text("已停用", "Disabled")}` },
        { title: text("操作", "Actions"), render: (_, row) => <div className={styles.actions}><Button disabled={unknown} onClick={() => edit(row)}>{text("修正", "Edit")}</Button>
          <ActionButton variant="secondary" label={text("历史", "History")} onAction={() => command.run(() => api.history(row.id), value => setHistory(value.rows))} /></div> }
      ]} /></ListSection>
      {history.length > 0 && <ListSection title={text("获权历史版本", "Authorized history")}><Table<CollaborationMapping> rowKey="revision" dataSource={history} pagination={false} columns={[
        { title: text("版本", "Revision"), dataIndex: "revision" }, { title: text("目标", "Target"), render: (_, row) => row.target.objectId },
        { title: text("原因", "Reason"), dataIndex: "reason" }, { title: text("操作人", "Changed by"), dataIndex: "updatedBy" }, { title: text("时间", "Time"), dataIndex: "updatedAt" }
      ]} /></ListSection>}
    </>}
  </QueryState></div>;
}
function RunDetail({ id }: { id: string }) {
  const api = useCollaborationApi(), runtime = useAdminRuntime(), text = useText(), command = useCommand(), navigate = useNavigate();
  const query = useQuery({ queryKey: ["collaboration", runtime.currentSessionEpoch(), "run", id], queryFn: ({ signal }) => api.detail(id, signal), refetchOnWindowFocus: false });
  const [mappingId, setMappingId] = useState(""), [mappingRevision, setMappingRevision] = useState("");
  const row = query.data, refresh = async () => { await query.refetch({ throwOnError: true }); };
  return <div className={styles.stack}><div className={styles.actions}><Button onClick={() => navigate(COLLABORATION_PAGE_PATH)}>{text("返回协作列表", "Back to collaborations")}</Button>
    <ActionButton label={text("刷新原记录", "Refresh original record")} onAction={refresh} /></div>
    {command.error && <Alert type="error" title={command.error} />}
    <QueryState loading={query.isPending} error={query.error} onRetry={refresh}>{row && <><State value={row.state} />
      <RecordFacts items={[{ key: "id", label: text("协作编号", "Collaboration ID"), value: row.run.id, wide: true },
        { key: "source", label: text("来源对象 / 原事件", "Source / original event"), value: `${row.run.source.objectId} · ${row.run.sourceEventId}`, wide: true },
        { key: "target", label: text("冻结目标", "Pinned target"), value: row.run.mapping?.target.objectId ?? text("待显式关联", "Needs a mapping") },
        { key: "mapping", label: text("采用映射版本", "Mapping revision"), value: row.run.mapping ? `${row.run.mapping.id} · ${row.run.mapping.revision}` : "—", wide: true }]} />
      {["partial", "unknown"].includes(row.state) && <Alert type="warning" title={text("已完成步骤保持原结果", "Completed steps keep their original results")}
        description={text("核对结果不明的原动作，或接续未派发步骤。取消和超时不表示业务已回滚。", "Check an unknown original result or continue an undispatched step. Cancellation and timeout do not prove rollback.")} />}
      {!row.run.mapping && <ListSection title={text("确认当前唯一关联", "Confirm the current unique mapping")}><div className={styles.fields}>
        <label>{text("映射编号", "Mapping ID")}<Input value={mappingId} onChange={event => setMappingId(event.target.value)} /></label>
        <label>{text("映射版本", "Mapping revision")}<Input type="number" min={1} value={mappingRevision} onChange={event => setMappingRevision(event.target.value)} /></label></div>
        <ActionButton label={text("确认关联", "Confirm mapping")} disabled={!mappingId || !mappingRevision || command.busy}
          onAction={() => command.run(() => api.select(id, { revision: row.run.revision, mappingId, mappingRevision: Number(mappingRevision) }), refresh)} /></ListSection>}
      <ListSection title={text("原业务步骤", "Original business steps")}><Table rowKey="stepId" dataSource={row.steps} pagination={false} columns={[
        { title: text("步骤", "Step"), dataIndex: "stepId" }, { title: text("状态", "State"), render: (_, step) => <State value={step.state} /> },
        { title: text("原动作键", "Original action key"), render: (_, step) => <span className={styles.reference}>{step.actionKey ?? "—"}</span> },
        { title: text("原结果", "Original result"), render: (_, step) => <span className={styles.reference}>{step.originalResult ? `${step.originalResult.type} · ${step.originalResult.id}` : "—"}</span> },
        { title: text("处理", "Action"), render: (_, step) => step.executionId && !["success", "failed", "cancelled"].includes(step.state) ? <ActionButton variant="secondary"
          label={step.recovery === "read_original_result" ? text("核对原结果", "Check original result") : text("接续原步骤", "Continue original step")}
          onAction={() => command.run(() => api.step(id, step.stepId, step.recovery === "read_original_result" ? "reconcile" : "resume"), refresh)} /> : "—" }
      ]} /></ListSection></>}</QueryState>
  </div>;
}
function Overview() {
  const api = useCollaborationApi(), runtime = useAdminRuntime(), text = useText(), navigate = useNavigate();
  const [cursor, setCursor] = useState<string>(), [view, setView] = useState("runs");
  const query = useQuery({ queryKey: ["collaboration", runtime.currentSessionEpoch(), "runs", cursor], queryFn: ({ signal }) => api.runs(cursor, signal), enabled: view === "runs" });
  return <><Tabs activeKey={view} onChange={setView} items={[{ key: "runs", label: text("协作记录", "Collaborations") }, { key: "mappings", label: text("显式关联", "Mappings") }]} />
    {view === "mappings" ? <MappingPanel /> : <QueryState loading={query.isPending} error={query.error} onRetry={() => query.refetch()}>
      <Table<CollaborationRun> rowKey="id" dataSource={query.data?.rows ?? []} pagination={false} columns={[
        { title: text("来源对象", "Source object"), render: (_, row) => row.source.objectId },
        { title: text("关联目标", "Target"), render: (_, row) => row.mapping?.target.objectId ?? "—" },
        { title: text("关联状态", "Mapping state"), render: (_, row) => <State value={row.status} /> },
        { title: text("更新时间", "Updated"), dataIndex: "updatedAt" },
        { title: text("操作", "Action"), render: (_, row) => <Button onClick={() => navigate(`${COLLABORATION_PAGE_PATH}/runs/${encodeURIComponent(row.id)}`)}>{text("查看步骤与结果", "View steps and results")}</Button> }
      ]} />
      <div className={styles.actions}><Button disabled={!cursor} onClick={() => setCursor(undefined)}>{text("返回首页", "First page")}</Button>
        <Button disabled={!query.data?.nextCursor} onClick={() => setCursor(query.data!.nextCursor!)}>{text("下一页", "Next page")}</Button></div>
    </QueryState>}</>;
}
export function CollaborationPage() {
  const { user, tenant, sessionVerified } = useAdminSession(), runtime = useAdminRuntime(), text = useText(), location = useLocation();
  const identity = JSON.stringify([runtime.currentSessionEpoch(), user?.id, user?.permissions, user?.dataScope]);
  if (!sessionVerified || !canManageCollaboration(user)) return <Result status="403" title={text("需要当前租户协作管理权限", "Current tenant collaboration permission required")} />;
  const match = location.pathname.match(/^\/settings\/collaboration\/runs\/([a-zA-Z0-9_.:-]+)$/u);
  return <div className={styles.stack} key={identity}><PageHeading brandName={resolveAdminBrandName(tenant, user)} title={text("跨Core协作", "Cross-Core collaboration")} />
    {match ? <RunDetail key={match[1]} id={match[1]} /> : location.pathname === COLLABORATION_PAGE_PATH ? <Overview /> : <Result status="404" title="404" />}</div>;
}
