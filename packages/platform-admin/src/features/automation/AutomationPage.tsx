/** 受权自动化管理：草稿/不可变发布/原实例与通知分开。刷新只读，推进和恢复均为显式单次请求。 */
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router-dom";
import { Tag } from "antd";
import { PageHeading, QueryState, resolveAdminBrandName } from "../../shell";
import { ActionButton, Alert, Button, ConfirmAction, ListSection, RecordFacts, Result, Table, Tabs } from "../../components/ui";
import { useAdminRuntime, useAdminSession } from "../../runtime";
import { AUTOMATION_PAGE_PATH, canManageAutomation, useAutomationApi, type Rule, type RuleRow, type ExecutionRow } from "./client";
import { AutomationRuleForm } from "./RuleForm";
import { executionLabels, reasonLabels, useAutomationText } from "./labels";
import type { AutomationExecutionSummary, AutomationWorkerResult } from "@rental-os/platform-contracts/automation";
import type { PlatformEventSummary } from "@rental-os/platform-contracts/events";
import styles from "./Automation.module.css";

function useAutomationCommand() {
  const runtime = useAdminRuntime(), epoch = runtime.currentSessionEpoch(), text = useAutomationText();
  const pending = useRef<Promise<unknown> | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<string>();
  const current = () => runtime.currentSessionEpoch() === epoch && runtime.getSession().sessionVerified && canManageAutomation(runtime.getSession().user);
  const run = <T,>(work: () => Promise<T>, accept?: (result: T) => Promise<void> | void): Promise<unknown> => {
    if (pending.current) return pending.current;
    if (!current()) return Promise.reject(new Error(text("会话已变化，请重新打开", "Session changed. Reopen this page.")));
    setBusy(true); setError(undefined);
    const request = Promise.resolve().then(work).then(async result => { if (current()) await accept?.(result); return result; })
      .catch(error => { if (current()) setError(text("操作结果未确认，请刷新原记录核对。", "The outcome is unconfirmed. Refresh the original record.")); throw error; })
      .finally(() => { pending.current = null; if (current()) setBusy(false); });
    pending.current = request; return request;
  };
  return { run, busy, error };
}

function ExecutionBadge({ state }: { state: ExecutionRow["state"] }) {
  const text = useAutomationText();
  return <Tag color={state === "success" ? "success" : ["failed", "denied"].includes(state) ? "error"
    : ["unknown", "manual", "cancel_requested", "waiting_approval"].includes(state) ? "warning" : "default"}>{text(...executionLabels[state])}</Tag>;
}
const executionPath = (id: string) => `${AUTOMATION_PAGE_PATH}/executions/${encodeURIComponent(id)}`;
const rulePath = (id: string) => `${AUTOMATION_PAGE_PATH}/rules/${encodeURIComponent(id)}`;

function Reprocess({ execution }: { execution: AutomationExecutionSummary }) {
  const api = useAutomationApi(), runtime = useAdminRuntime(), text = useAutomationText(), navigate = useNavigate();
  const command = useAutomationCommand(), [candidate, setCandidate] = useState<Rule>();
  const [uncertain, setUncertain] = useState(false);
  const key = JSON.stringify(["automation-reprocess", runtime.getSession().user?.tenantId, runtime.getSession().user?.id, execution.id]);
  useEffect(() => { setUncertain(Boolean(localStorage.getItem(key))); }, [key]);
  const terminal = ["success", "failed", "denied", "cancelled", "skipped"].includes(execution.state);
  if (!execution.eventId || !terminal) return null;
  return <ListSection title={text("按新版本处理", "Process with a new version")}>
    <p className={styles.note}>{text("仅在原结果已明确且七天重放期内，明确创建新版本实例。历史实例保留。", "Create a new-version run only after the original outcome is known and within seven days. The original run remains.")}</p>
    {command.error && <Alert type="warning" title={command.error} />}
    {uncertain && <Alert type="warning" title={text("请求定位已保留；只读原请求结果。", "The request reference is retained. Read its original result.")}
      description={<ActionButton variant="secondary" label={text("核对新版本请求", "Check original request")} disabled={command.busy}
        onAction={() => command.run(async () => { const prior = localStorage.getItem(key); if (!prior) throw new Error("original_request_missing");
          const result = await api.reprocessResult(execution.id, JSON.parse(prior));
          if (result.state !== "recorded" || !result.id) throw new Error("original_result_unknown"); return result;
        }, result => { localStorage.removeItem(key); setUncertain(false); navigate(executionPath(result.id!)); })} />} />}
    <ActionButton variant="secondary" label={text("读取当前发布版", "Read current publication")} disabled={command.busy}
      onAction={() => command.run(() => api.rule(execution.ruleId), value => { setCandidate(value); })} />
    {candidate && (candidate.enabled && candidate.publishedVersion! > execution.ruleVersion && candidate.publishedHash ? <div className={styles.actions}>
      <span>{candidate.name} · v{candidate.publishedVersion}</span><ConfirmAction tone="neutral" disabled={command.busy || uncertain}
        label={text("确认按新版本处理", "Confirm new-version run")} onConfirm={() => command.run(async () => {
          const prior = localStorage.getItem(key), saved: { requestId: string; version: number; definitionHash: string } = prior ? JSON.parse(prior)
            : { requestId: crypto.randomUUID(), version: candidate.publishedVersion!, definitionHash: candidate.publishedHash! };
          if (prior) throw new Error("original_request_requires_read");
          if (saved.version !== candidate.publishedVersion || saved.definitionHash !== candidate.publishedHash) throw new Error("original_request_requires_review");
          localStorage.setItem(key, JSON.stringify(saved)); setUncertain(true);
          return api.reprocess(execution.id, saved);
        }, result => { localStorage.removeItem(key); setUncertain(false); navigate(executionPath(result.id)); })} /></div>
      : <p>{text("当前没有可用的新发布版本。", "No eligible newer publication is available.")}</p>)}
  </ListSection>;
}

function ExecutionDetail({ id }: { id: string }) {
  const api = useAutomationApi(), runtime = useAdminRuntime(), text = useAutomationText(), navigate = useNavigate(), command = useAutomationCommand();
  const detail = useQuery({ queryKey: ["automation", runtime.currentSessionEpoch(), "execution", id], queryFn: ({ signal }) => api.execution(id, signal),
    meta: { liveRefresh: false }, refetchOnWindowFocus: false });
  const row = detail.data;
  const refresh = () => detail.refetch({ throwOnError: true });
  const act = (action: "cancel" | "reconcile" | "resume") => command.run(() => api.executionAction(id, action), async () => { await refresh(); });
  return <div className={styles.stack}><div className={styles.actions}><Button onClick={() => navigate(`${AUTOMATION_PAGE_PATH}?view=executions`)}>{text("返回执行列表", "Back to runs")}</Button>
    <ActionButton variant="secondary" label={text("刷新原记录", "Refresh original record")} onAction={refresh} />
    {row && <Button onClick={() => navigate(rulePath(row.ruleId))}>{text("查看当前规则", "View current rule")}</Button>}</div>
    {command.error && <Alert type="error" title={command.error} />}
    <QueryState loading={detail.isPending} error={detail.error} onRetry={refresh}>{row && <>
      <ExecutionBadge state={row.state} /><p>{text(...reasonLabels[row.reason])}</p>
      <RecordFacts items={[
        { key: "id", label: text("执行编号", "Run ID"), value: row.id, wide: true },
        { key: "version", label: text("原规则版本", "Original rule version"), value: `${row.ruleId} · v${row.ruleVersion}`, wide: true },
        { key: "delegate", label: text("原委托账号", "Original delegate"), value: row.delegateUserId ?? text("原服务未提供", "Not provided by this server"), wide: true },
        { key: "hash", label: text("原发布摘要", "Original publication hash"), value: row.ruleHash, wide: true },
        { key: "attempt", label: text("实际尝试 / 上限", "Attempts / limit"), value: `${row.attempt} / ${row.maxAttempts}` },
        { key: "next", label: text("下次观察或尝试", "Next observation or attempt"), value: row.nextAttemptAt },
        { key: "created", label: text("登记时间", "Created"), value: row.createdAt },
        { key: "finished", label: text("结束时间", "Finished"), value: row.finishedAt },
        { key: "action", label: text("原动作键", "Original action key"), value: <p className={styles.value}>{row.actionKey}</p>, wide: true },
        { key: "event", label: text("来源事件", "Source event"), value: row.eventId, wide: true },
        { key: "result", label: text("原结果引用", "Original result"), value: row.originalResult ? `${row.originalResult.type} · ${row.originalResult.id}` : text("尚无可靠结果", "No confirmed result"), wide: true },
        { key: "approval", label: text("原批准引用", "Original approval"), value: row.approvalReference, wide: true }
      ]} />
      {row.recovery === "read_original_result" && <Alert type="warning" title={text("结果不明时只核对原动作。取消不代表业务回滚。", "Verify the original action when the outcome is unknown. Cancellation does not roll back business facts.")} />}
      <div className={styles.actions}>
        {row.recovery === "read_original_result" && ["unknown", "manual", "cancel_requested"].includes(row.state) && <ActionButton variant="secondary"
          label={text("安排原结果核对", "Schedule result check")} disabled={command.busy} onAction={() => act("reconcile")} />}
        {row.recovery !== "read_original_result" && ["manual", "waiting_approval"].includes(row.state)
          && ["dependency_unavailable", "preparation_changed", "approval_required"].includes(row.reason) && <ConfirmAction tone="neutral"
            label={text("继续未派发实例", "Resume unsubmitted run")} disabled={command.busy} onConfirm={() => act("resume")} />}
        {!["success", "failed", "denied", "cancelled", "skipped", "cancel_requested"].includes(row.state) && <ConfirmAction
          label={text("请求取消", "Request cancellation")} disabled={command.busy} onConfirm={() => act("cancel")} />}
      </div><Reprocess execution={row} />
    </>}</QueryState></div>;
}

function RuleEditor({ id }: { id?: string }) {
  const api = useAutomationApi(), runtime = useAdminRuntime(), text = useAutomationText(), navigate = useNavigate(), cache = useQueryClient();
  const epoch = runtime.currentSessionEpoch(), command = useAutomationCommand();
  const [created, setCreated] = useState<Rule>();
  const catalog = useQuery({ queryKey: ["automation", epoch, "catalog"], queryFn: ({ signal }) => api.catalog(signal), meta: { liveRefresh: false } });
  const ruleKey = ["automation", epoch, "rule", id];
  const rule = useQuery({ queryKey: ruleKey, queryFn: ({ signal }) => api.rule(id!, signal), enabled: Boolean(id),
    staleTime: Infinity, refetchOnWindowFocus: false, meta: { liveRefresh: false } });
  const onSaved = async (result: Rule) => {
    cache.setQueryData(["automation", epoch, "rule", result.id], result);
    await cache.invalidateQueries({ queryKey: ["automation", epoch, "rules"] });
    if (!id) setCreated(result);
  };
  const current = id ? rule.data : created;
  return <div className={styles.stack}><div className={styles.actions}><Button onClick={() => navigate(AUTOMATION_PAGE_PATH)}>{text("返回规则列表", "Back to rules")}</Button>
    {current?.enabled && <ConfirmAction label={text("停用规则", "Disable rule")} disabled={command.busy}
      onConfirm={() => command.run(() => api.disable(current), async () => {
        if (id) await rule.refetch({ throwOnError: true });
        else { setCreated(undefined); navigate(AUTOMATION_PAGE_PATH); }
        await cache.invalidateQueries({ queryKey: ["automation", epoch, "rules"] });
      })} />}</div>
    {current && <p className={styles.note}>{text("草稿修订", "Draft revision")} {current.revision} · {text("已发布版本", "Published version")} {current.publishedVersion ?? "—"}
      · {current.enabled ? text("已启用", "Enabled") : text("已停用", "Disabled")}</p>}
    {command.error && <Alert type="error" title={command.error} />}
    <QueryState loading={catalog.isPending || Boolean(id && rule.isPending)} error={catalog.error ?? rule.error}
      onRetry={async () => { await catalog.refetch({ throwOnError: true }); if (id) await rule.refetch({ throwOnError: true }); }}>
      {catalog.data && (!id || rule.data) && <AutomationRuleForm key={`${current?.id ?? "new"}:${current?.revision ?? 0}`} rule={current} catalog={catalog.data} onSaved={onSaved} />}
    </QueryState></div>;
}

function Overview() {
  const api = useAutomationApi(), runtime = useAdminRuntime(), text = useAutomationText(), location = useLocation(), navigate = useNavigate();
  const epoch = runtime.currentSessionEpoch(), command = useAutomationCommand(), cache = useQueryClient();
  const requested = new URLSearchParams(location.search).get("view"), view = ["rules", "executions", "events", "inbox"].includes(requested ?? "") ? requested! : "rules";
  const [cursors, setCursors] = useState<Record<string, string[]>>({}), cursor = cursors[view]?.at(-1);
  const [advance, setAdvance] = useState<AutomationWorkerResult>();
  const state = useQuery({ queryKey: ["automation", epoch, "state"], queryFn: ({ signal }) => api.state(signal), meta: { liveRefresh: false } });
  const rules = useQuery({ queryKey: ["automation", epoch, "rules", cursor], enabled: view === "rules", queryFn: ({ signal }) => api.rules(cursor, signal) });
  const executions = useQuery({ queryKey: ["automation", epoch, "executions", cursor], enabled: view === "executions", queryFn: ({ signal }) => api.executions(cursor, undefined, signal) });
  const events = useQuery({ queryKey: ["automation", epoch, "events", cursor], enabled: view === "events", queryFn: ({ signal }) => api.events(cursor, signal) });
  const inbox = useQuery({ queryKey: ["automation", epoch, "inbox", cursor], enabled: view === "inbox", queryFn: ({ signal }) => api.inbox(cursor, signal) });
  const selected = view === "rules" ? rules : view === "executions" ? executions : view === "events" ? events : inbox;
  const refresh = async () => { await cache.invalidateQueries({ queryKey: ["automation", epoch] }, { throwOnError: true }); };
  const pager = <div className={styles.actions}><Button disabled={!cursor} onClick={() => setCursors(value => ({ ...value, [view]: value[view]?.slice(0, -1) ?? [] }))}>{text("上一页", "Previous")}</Button>
    <Button disabled={!selected.data?.nextCursor || selected.isFetching} onClick={() => setCursors(value => ({ ...value, [view]: [...(value[view] ?? []), selected.data!.nextCursor!] }))}>{text("下一页", "Next")}</Button></div>;
  return <div className={styles.stack}>
    <QueryState loading={state.isPending} error={state.error} onRetry={() => state.refetch()}>{state.data && <>
      <p className={styles.note}>{state.data.worker === "disabled" ? text("后台调度未启用；可明确推进一轮。", "Background scheduling is disabled. You can explicitly advance one cycle.")
        : state.data.worker === "running" ? text("后台调度运行中。", "Background scheduling is running.") : text("后台调度已停止。", "Background scheduling is stopped.")}
        {state.data.paused && ` ${text("本租户已暂停派发。", "Dispatch is paused for this tenant.")}`}</p>
      <div className={styles.actions}><ActionButton variant="secondary" label={text("刷新", "Refresh")} onAction={refresh} />
        <ConfirmAction tone="neutral" label={text("推进一轮", "Advance one cycle")} disabled={command.busy || state.data.paused}
          onConfirm={() => command.run(api.advance, async result => { setAdvance(result); await refresh(); })} />
        <ConfirmAction tone="neutral" label={state.data.paused ? text("恢复派发", "Resume dispatch") : text("暂停派发", "Pause dispatch")}
          disabled={command.busy} onConfirm={() => command.run(() => api.pause(!state.data!.paused), refresh)} />
      </div></>}</QueryState>
    {command.error && <Alert type="error" title={command.error} />}
    {advance && <p>{text("本轮已领取", "Claimed this cycle")} {advance.claimed} · {text("原结果核对", "Result checks")} {advance.reconciled}
      · {text("已确认成功", "Confirmed success")} {advance.succeeded} · {text("待后续处理", "Deferred")} {advance.deferred}</p>}
    <Tabs activeKey={view} onChange={key => navigate(`${AUTOMATION_PAGE_PATH}?view=${key}`)} items={[
      { key: "rules", label: text("规则", "Rules") }, { key: "executions", label: text("执行记录", "Runs") },
      { key: "events", label: text("来源事件", "Events") }, { key: "inbox", label: text("我的通知", "My notifications") }
    ]} />
    <QueryState loading={selected.isPending} error={selected.error} onRetry={() => selected.refetch()}>
      {view === "rules" && <Table<RuleRow> rowKey="id" dataSource={rules.data?.rows ?? []} pagination={false}
        toolbar={<Button type="primary" onClick={() => navigate(`${AUTOMATION_PAGE_PATH}/new`)}>{text("新建规则", "New rule")}</Button>}
        columns={[{ title: text("名称", "Name"), dataIndex: "name" }, { title: text("状态", "Status"), render: (_, row) => row.enabled ? text("已启用", "Enabled") : text("已停用", "Disabled") },
          { title: text("发布版本", "Published version"), render: (_, row) => row.publishedVersion ?? "—" }, { title: text("更新时间", "Updated"), dataIndex: "updatedAt" },
          { title: text("操作", "Action"), render: (_, row) => <div className={styles.actions}>
            <Button type="link" onClick={() => navigate(rulePath(row.id))}>{text("查看与编辑", "View and edit")}</Button>
            {row.enabled && <ConfirmAction tone="neutral" label={text("停用", "Disable")} disabled={command.busy}
              onConfirm={() => command.run(() => api.disable(row), refresh)} />}
          </div> }]} />}
      {view === "executions" && <Table<ExecutionRow> rowKey="id" dataSource={executions.data?.rows ?? []} pagination={false} columns={[
        { title: text("登记时间", "Created"), dataIndex: "createdAt" }, { title: text("状态", "Status"), render: (_, row) => <ExecutionBadge state={row.state} /> },
        { title: text("原因", "Reason"), render: (_, row) => text(...reasonLabels[row.reason]) },
        { title: text("尝试", "Attempts"), render: (_, row) => `${row.attempt}/${row.maxAttempts}` },
        { title: text("操作", "Action"), render: (_, row) => <Button type="link" onClick={() => navigate(executionPath(row.id))}>{text("查看详情", "View details")}</Button> }]} />}
      {view === "events" && <Table<PlatformEventSummary> rowKey="id" dataSource={events.data?.rows ?? []} pagination={false} columns={[
        { title: text("事件", "Event"), render: (_, row) => `${row.sourceKind === "platform" ? `Platform / ${row.source}` : row.coreId} · ${row.type} v${row.version}` },
        { title: text("对象与版本", "Object and version"), render: (_, row) => `${row.objectType} · ${row.objectId} · ${row.objectVersion}` },
        { title: text("状态", "State"), render: (_, row) => ({ recorded: text("已登记", "Recorded"), late: text("迟到", "Late"), sequence_gap: text("序号缺失", "Sequence gap"), unsupported_version: text("版本不兼容", "Unsupported version") })[row.state] },
        { title: text("发生时间", "Occurred"), dataIndex: "occurredAt" }, { title: text("关联标识", "Correlation"), render: (_, row) => <p className={styles.value}>{row.id}<br />{row.rootEventId}</p> }]} />}
      {view === "inbox" && <Table rowKey="id" dataSource={inbox.data?.rows ?? []} pagination={false} columns={[
        { title: text("标题", "Title"), dataIndex: "title" }, { title: text("内容", "Message"), render: (_, row) => <p className={styles.value}>{row.text}</p> },
        { title: text("送达时间", "Delivered"), dataIndex: "sentAt" }, { title: text("操作", "Action"), render: (_, row) => <Button type="link" onClick={() => navigate(executionPath(row.executionId))}>{text("查看来源", "View source")}</Button> }]} />}
      {pager}
    </QueryState></div>;
}

export function AutomationPage() {
  const { user, tenant, sessionVerified } = useAdminSession(), runtime = useAdminRuntime(), text = useAutomationText(), { pathname } = useLocation();
  if (!sessionVerified || !canManageAutomation(user)) return <Result status="403" title={text("需要租户自动化管理权限", "Tenant automation permission required")} />;
  const rule = pathname.match(/^\/settings\/automation\/rules\/(rule_[a-f0-9-]{36})$/u);
  const execution = pathname.match(/^\/settings\/automation\/executions\/(auto_[a-f0-9-]{36})$/u);
  const page = rule ? <RuleEditor key={rule[1]} id={rule[1]} /> : execution ? <ExecutionDetail key={execution[1]} id={execution[1]} />
    : pathname === `${AUTOMATION_PAGE_PATH}/new` ? <RuleEditor /> : pathname === AUTOMATION_PAGE_PATH ? <Overview /> : <Result status="404" title="404" />;
  return <div className={styles.stack} key={runtime.currentSessionEpoch()}><PageHeading brandName={resolveAdminBrandName(tenant, user)} title={text("自动化", "Automation")} />{page}</div>;
}
