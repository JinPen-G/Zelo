/** 当前本人原Task的只读检索和事件/收据投影。时间只筛选原创建时间，分页不假称全量。
 * 切换身份清空结果；从此页不能创建、批准、执行或重新发送 unknown。
 */
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { TICKETS_AI_TASK_HTTP as contract, TICKETS_START_TOOL, type TicketsAiTaskAction, type TicketsAiTaskResponses } from "@rental-os/example-tickets-core/ai-http";
import { AI_TASK_STATUSES_DRAFT } from "@rental-os/platform-contracts/ai-task";
import { CorePage, useCoreRequest, useLocale } from "@rental-os/platform-admin/core";
import { useAdminRuntime } from "@rental-os/platform-admin/runtime";
import { ActionButton, Alert, DatePicker, Select, Table } from "@rental-os/platform-admin/ui";
import styles from "./tickets-ai-debug.module.css";

type Result = TicketsAiTaskResponses["result"];
const statusNames: Record<typeof AI_TASK_STATUSES_DRAFT[number], [string, string]> = {
  queued: ["待准备", "Queued"], running: ["进行中", "Running"], waiting_input: ["等待输入", "Awaiting input"],
  waiting_confirmation: ["等待批准", "Awaiting approval"], waiting_external: ["等待原结果", "Awaiting original result"],
  cancel_requested: ["已请求取消", "Cancellation requested"], succeeded: ["完成", "Completed"], partially_succeeded: ["部分完成", "Partly completed"],
  failed: ["失败", "Failed"], cancelled: ["已取消", "Cancelled"]
};
export function TicketsAiObservationPage() {
  const { request } = useCoreRequest(), { locale } = useLocale(), runtime = useAdminRuntime(), epoch = runtime.currentSessionEpoch();
  const en = locale === "en-US", text = (zh: string, english: string) => en ? english : zh;
  const [range, setRange] = useState<ComponentProps<typeof DatePicker.RangePicker>["value"]>(null);
  const from = range?.[0]?.toISOString(), before = range?.[1]?.toISOString();
  const [status, setStatus] = useState<typeof AI_TASK_STATUSES_DRAFT[number]>();
  const [page, setPage] = useState<TicketsAiTaskResponses["taskList"]>(), [result, setResult] = useState<Result>();
  const [source, setSource] = useState<TicketsAiTaskResponses["originalInput"]>(), [approval, setApproval] = useState<TicketsAiTaskResponses["approval"]>();
  const [eventsFailed, setEventsFailed] = useState(false);
  const [diagnostics, setDiagnostics] = useState<TicketsAiTaskResponses['taskDiagnostics']>();
  const [events, setEvents] = useState<TicketsAiTaskResponses["taskEvents"]>(), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const [ownerEpoch, setOwnerEpoch] = useState(epoch);
  const [invalid, setInvalid] = useState(false), [applied, setApplied] = useState("");
  const boundary = useRef<AbortController | null>(null), flight = useRef(false), generation = useRef(0);
  useEffect(() => { const controller = new AbortController(); boundary.current = controller; generation.current++; flight.current = false;
    setOwnerEpoch(epoch);
    setPage(undefined); setResult(undefined); setSource(undefined); setApproval(undefined); setEvents(undefined); setDiagnostics(undefined); setEventsFailed(false); setBusy(false); setFailed(false);
    return () => controller.abort(); }, [epoch]);
  const current = () => { if (runtime.currentSessionEpoch() !== epoch || !boundary.current || boundary.current.signal.aborted) throw Error("AI observation identity changed"); return boundary.current.signal; };
  const consume = async <Action extends TicketsAiTaskAction>(action: Action, value: unknown): Promise<TicketsAiTaskResponses[Action]> => {
    const route = contract[action], data = route.body.parse(value);
    const output = await request(route.path, { method: "post", data, signal: current(), retryAuthentication: false }); current();
    return route.response.parse(output) as TicketsAiTaskResponses[Action];
  };
  const perform = async (read: () => Promise<void>) => {
    if (flight.current) return; current(); const selected = generation.current; flight.current = true; setBusy(true); setFailed(false);
    try { await read(); } catch (error) { if (selected === generation.current && !boundary.current?.signal.aborted) {
      setFailed(true); setPage(undefined); setResult(undefined); setSource(undefined); setApproval(undefined); setEvents(undefined); setDiagnostics(undefined); } throw error; }
    finally { if (selected === generation.current) { flight.current = false; setBusy(false); } }
  };
  const queryKey = JSON.stringify([from, before, status]);
  const load = (next = false) => perform(async () => {
    if (from && before && Date.parse(from) >= Date.parse(before)) { setInvalid(true); throw Error("Invalid time range"); }
    setInvalid(false); setResult(undefined); setSource(undefined); setApproval(undefined); setEvents(undefined); setDiagnostics(undefined); setEventsFailed(false);
    const selected = await consume("taskList", { ...(from ? { createdFrom: from } : {}), ...(before ? { createdBefore: before } : {}), status,
      ...(next && applied === queryKey && page?.nextCursor ? { cursor: page.nextCursor } : {}), limit: 20 });
    current(); setPage(selected); setApplied(queryKey);
  });
  const readTask = (taskId: string) => perform(async () => {
    setResult(undefined); setSource(undefined); setApproval(undefined); setEvents(undefined); setDiagnostics(undefined); setEventsFailed(false);
    const original = await consume("result", { taskId });
    const input = await consume("originalInput", { operationId: original.operationId });
    const decision = original.step ? await consume("approval", { taskId }) : undefined;
    const after = await consume("result", { taskId });
    if (original.taskId !== taskId || JSON.stringify(original) !== JSON.stringify(after)
      || input.binding?.original.command.ticketId !== original.ticketId || decision && decision.taskId !== taskId) throw Error("Original task changed");
    // 历史Task没有新read_events政策时不补授；其原事实/收据仍可独立读取。
    let timeline: TicketsAiTaskResponses["taskEvents"] | undefined;
    try { timeline = await consume("taskEvents", { taskId, after: "0", limit: 30 }); }
    catch { current(); setEventsFailed(true); }
    if (timeline && timeline.taskId !== taskId) throw Error("Original task changed");
    // 事件读取失败可能是撤权；独立原结果须在这之后再次现场复权，不能交付此前缓存。
    const delivery = await consume("result", { taskId });
    if (JSON.stringify(original) !== JSON.stringify(delivery)) throw Error("Original task changed");
    current(); setResult(original); setSource(input); setApproval(decision); setEvents(timeline);
  });
  return <CorePage><div className={styles.stack} aria-busy={busy} data-tickets-ai-observation="tasks">
    <p>{text("仅查看当前成员受权的工单任务。读取轨迹不会执行动作；未取得原记录时不能推断未消耗。", "View ticket tasks authorized for the current member. Reading history does not execute actions. Missing records do not prove no consumption.")}</p>
    <div className={styles.actions}>
      <DatePicker.RangePicker showTime allowEmpty={[true, true]} value={range} disabled={busy} onChange={setRange}
        aria-label={text("任务创建时间范围", "Task creation time range")} placeholder={[text("创建起点", "Created from"), text("创建终点（不含）", "Created before (exclusive)")]} />
      <Select allowClear aria-label={text("任务状态", "Task status")} value={status} disabled={busy} options={AI_TASK_STATUSES_DRAFT.map(value => ({ value, label: statusNames[value][en ? 1 : 0] }))}
        onChange={value => setStatus(value as typeof status)} />
      <ActionButton intent="review" label={text("查询本人任务", "Find my tasks")} disabled={busy} onAction={() => load()} />
    </div>
    {invalid && <Alert type="error" title={text("请填写带时区的有效起止时间", "Enter valid times with a timezone")} />}
    {failed && !invalid && <Alert type="warning" title={text("当前轨迹不可读", "Task history is unavailable")}
      description={text("核对当前身份、权限和原数据。尚未取得记录不是空任务或可重做的证明。", "Check current identity, access and original data. An unavailable record is not proof of an empty task or permission to repeat it.")} />}
    {ownerEpoch === epoch && page && applied !== queryKey && <p role="status">{text("筛选已改变，请重新查询。", "Filters changed. Run the query again.")}</p>}
    {ownerEpoch === epoch && page && applied === queryKey && <>
      {!page.items.length && <p>{text("此受权范围和时间内尚无任务。", "No tasks were found in this authorized scope and time range.")}</p>}
      <Table rowKey="taskId" dataSource={page.items} pagination={false} columns={[
        { title: text("原任务", "Original task"), dataIndex: "taskId", render: (value: string) => <code>{value}</code> },
        { title: text("状态", "Status"), dataIndex: "status", render: (value: typeof AI_TASK_STATUSES_DRAFT[number]) => statusNames[value][en ? 1 : 0] },
        { title: text("创建时间", "Created at"), dataIndex: "createdAt", render: (value: string) => new Date(value).toLocaleString(locale) },
        { title: text("操作", "Action"), key: "actions", render: (_, item) => <ActionButton intent="review" label={text("读取轨迹与原结果", "Read history and original result")}
          disabled={busy} onAction={() => readTask(item.taskId)} /> }
      ]} />
      <p className={styles.meta}>{text("当前页按最近更新时间排列；创建时间按本机时区选择，终点不含。", "This page is ordered by last update. Creation times use your local timezone; the end is exclusive.")}</p>
      {page.nextCursor && <ActionButton intent="review" label={text("下一页", "Next page")} disabled={busy} onAction={() => load(true)} />}
    </>}
    {ownerEpoch === epoch && result && <section className={styles.stack} aria-label={text("原任务轨迹", "Original task history")}>
      <h3>{text("原任务轨迹", "Original task history")}</h3>
      <p>{text("原工具", "Original tool")} <code>{TICKETS_START_TOOL.code}</code> · v{TICKETS_START_TOOL.version}</p>
      {source?.binding && <p>{text("事实来源", "Fact source")}：core:example-tickets:ticket · <code>{source.binding.original.fact.id}</code> · {text("原版本", "Original revision")} {source.binding.original.fact.revision}
        <br />{source.binding.original.fact.subject}</p>}
      {approval ? <p>{text("批准对象", "Approval target")}：<code>{approval.proposalId}</code> · v{approval.proposalRevision} · {approval.status}
        <br />{approval.decision ? text(`原人类决定：${approval.decision.decision === "approved" ? "批准" : "拒绝"}；有效期至 ${new Date(approval.decision.expiresAt).toLocaleString(locale)}`,
          `Original human decision: ${approval.decision.decision}; expires ${new Date(approval.decision.expiresAt).toLocaleString(locale)}`)
          : text("尚无已记录的人类决定。准备不是批准。", "No human decision is recorded. Preparation is not approval.")}</p>
        : <p>{text("原任务尚未登记待批准步骤。", "No approval step has been registered for this task.")}</p>}
      <TicketsAiOriginalUsage result={result} />
      <ActionButton intent="review" label={text("读取本任务脱敏诊断", "Read this task's redacted diagnostics")} disabled={busy} onAction={() => perform(async () => {
        setDiagnostics(undefined);
        const snapshot = await consume('taskDiagnostics', { taskId: result.taskId });
        const delivery = await consume('result', { taskId: result.taskId });
        if (JSON.stringify(delivery) !== JSON.stringify(result)) throw Error('Original task changed');
        current(); setDiagnostics(snapshot);
      })} />
      {diagnostics && <section aria-label={text('本任务脱敏诊断', 'Redacted task diagnostics')}>
        <p>{text('仅本进程有限观察，采样默认关闭；重启或缺样本不证明未执行，关联标识不能授权或恢复动作。',
          'A bounded process observation with sampling off by default. Restarts and missing samples do not prove no execution; correlation IDs cannot authorize or recover actions.')}</p>
        {!diagnostics.observations.length && <p>{text('尚无本对象的受权样本。', 'No authorized sample is available for this object.')}</p>}
        <ul>{diagnostics.observations.map((row, index) => <li key={`${row.correlationId}:${index}`}><code>{row.correlationId}</code> · {row.state} · {row.error}
          {' · '}{new Date(row.observedAt).toLocaleString(locale)}</li>)}</ul>
        {diagnostics.truncated && <p>{text('仅显示最近20条，不能当作完整任务账。', 'Only the latest 20 observations are shown, not the complete task ledger.')}</p>}
      </section>}
      <ActionButton intent="review" label={text("复制脱敏任务摘要", "Copy redacted task summary")} disabled={busy} onAction={() => perform(async () => {
        const latest = await consume("result", { taskId: result.taskId });
        if (JSON.stringify(latest) !== JSON.stringify(result)) throw Error("Original task changed");
        // 复制前重新受权；不复制事实正文、完整事件载荷、提示词或供应商数据。
        const summary = { format: "zelo-ticket-task-observation-1", taskId: latest.taskId, taskStatus: latest.taskStatus,
          tool: TICKETS_START_TOOL, business: latest.business, taskReconciliationRequired: latest.taskReconciliationRequired,
          resources: latest.resources ?? null, originalReceipt: latest.originalReceipt ? { operationId: latest.originalReceipt.operationId,
            ticketId: latest.originalReceipt.ticket.id, revision: latest.originalReceipt.ticket.revision, state: latest.originalReceipt.ticket.state } : null,
          execution: "read_only_no_dispatch" };
        current(); await navigator.clipboard.writeText(JSON.stringify(summary, null, 2)); current();
      })} />
      {result.originalReceipt && <p>{text("业务原收据", "Original business receipt")}：<code>{result.originalReceipt.operationId}</code> · {result.originalReceipt.ticket.state} · v{result.originalReceipt.ticket.revision}</p>}
    </section>}
    {eventsFailed && <Alert type="warning" title={text("原事件当前不可读", "Original events are unavailable")}
      description={text("当前权限、历史任务政策或数据可能不支持事件读取；没有补授权限或重发动作。已核的原收据单独显示。", "Current access, historical task policy or data may not permit event reads. No permission was added and no action was retried. Verified original receipts remain separate.")} />}
    {ownerEpoch === epoch && events && ("events" in events ? <section aria-label={text("原任务事件", "Original task events")}>
      <ol>{events.events.map(event => <li key={event.cursor}>{new Date(event.occurredAt).toLocaleString(locale)} · <code>{event.type}</code> · {event.type === "task.transition" ? statusNames[event.data.to][en ? 1 : 0]
        : event.type === "step.changed" ? `${event.data.status} · ${event.data.reason}` : text("已记录原事件", "Original event recorded")}</li>)}</ol>
      {events.hasMore && <ActionButton intent="review" label={text("继续读取事件", "Read more events")} disabled={busy} onAction={() => perform(async () => {
        const next = await consume("taskEvents", { taskId: events.taskId, after: events.nextCursor, limit: 30 });
        const delivery = await consume("result", { taskId: events.taskId });
        if (!result || next.taskId !== result.taskId || JSON.stringify(delivery) !== JSON.stringify(result)) throw Error("Original task changed");
        current(); setEvents(next);
      })} />}
    </section> : <Alert type="warning" title={text("原事件游标需重新核对", "The original event cursor needs checking")}
      description={text("缺少历史片段或版本不兼容，不补造事件，也不重新执行。", "History is incomplete or the version is unsupported. Do not invent events or execute again.")} />)}
  </div></CorePage>;
}

export function TicketsAiOriginalUsage({ result }: { result: Result }) {
  const { locale } = useLocale(), en = locale === "en-US", text = (zh: string, english: string) => en ? english : zh;
  return <section className={styles.stack} aria-label={text("原任务成本与资源", "Original task cost and resources")}>
    <h3>{text("原任务成本与资源", "Original task cost and resources")}</h3>
    <p>{text("原任务", "Original task")} <code>{result.taskId}</code> · {statusNames[result.taskStatus][en ? 1 : 0]}</p>
    <p>{text("业务结果", "Business result")}：{result.business === "committed" ? text("原工单收据已确认", "Original ticket receipt confirmed") : text("尚未确认提交", "Commit not confirmed")}</p>
    {result.taskReconciliationRequired && <Alert type="warning" title={text("原任务仍需核对", "Original task requires reconciliation")}
      description={text("已保留原键及资源预留。取消、超时和缺回执不表示回滚或可重新执行。", "Keep the original key and reservations. Cancellation, timeout and missing receipts do not mean rollback or permission to execute again.")} />}
    {result.resources ? <ul>{result.resources.map(row => <li key={row.kind}>{({ steps: text("累计步骤", "Cumulative steps"), calls: text("模型调用额度", "Model call allowance"),
      active_ms: text("累计活动毫秒", "Cumulative active milliseconds"), output_bytes: text("累计输出字节", "Cumulative output bytes") })[row.kind]}：
      {row.consumed} / {row.maximum} · {text("仍预留", "Reserved")} {row.reserved}</li>)}</ul> : <p>{text("原累计资源未读到，不能按零计算。", "Original cumulative resources are unavailable; they are not zero.")}</p>}
    <p>{text("本工单工具不调用模型；没有平台模型扣费或 Token 收据。Task 活动时间与输出字节来自原累计账，不是模型金额或业务金额。", "This ticket tool does not call a model; there is no platform model charge or token receipt. Task time and bytes come from the original cumulative ledger, separately from model charges and business money.")}</p>
    <p>{text("业务金额：此工单动作不涉及金额。供应商账单不由页面估算。", "Business money: this ticket action has no monetary operation. The page does not estimate provider charges.")}</p>
  </section>;
}
