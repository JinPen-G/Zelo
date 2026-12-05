/** 原投递/回执的受权管理投影；读取和刷新不联网核对或执行业务，动作沿原键及服务权威。 */
import { useQuery } from "@tanstack/react-query";
import { ActionButton, Alert, ConfirmAction, ListSection, RecordDetailLayout, RecordFacts } from "../../components/ui";
import { QueryState } from "../../shell";
import { useAdminRuntime } from "../../runtime";
import { canManageExternalIntegrations, useExternalIntegrationsApi } from "./client";
import { CommandError, useExternalCommand, useExternalText } from "./shared";
import styles from "./ExternalIntegrations.module.css";

export function useWebhookLabels() {
  const text = useExternalText();
  return {
    state: (value: string) => text(({ queued: "待投递", sending: "发送中", retry_wait: "等待有限重试", accepted: "已持久接收",
      rejected: "已拒绝", unknown: "结果待核", denied: "权限拒绝", expired: "已过期", manual: "待人工核对", pending: "业务待处理",
      succeeded: "业务成功", failed: "业务失败", not_observed: "业务未检查" } as Record<string, string>)[value] ?? value, value.replaceAll("_", " ")),
    reason: (value: string) => text(({ event_committed: "原事件已提交", transport_started: "运输已开始", durably_received: "接收方已持久保存报文",
      receiver_rejected: "接收方拒绝报文", transport_result_unknown: "发送结果尚未确认", transport_not_submitted: "已确认尚未提交到接收方",
      retry_exhausted: "已达到有限尝试次数", current_access_or_target_denied: "当前权限或原目标不可用", delivery_expired: "已超过接收时效",
      unsupported_version: "不支持原事件版本", original_receipt_observed: "已核对原回执", late: "迟到事件，待人工核对",
      sequence_gap: "断序事件，待人工核对" } as Record<string, string>)[value] ?? value, value.replaceAll("_", " "))
  };
}

export function WebhookRecord({ kind, id, onBack }: { kind: "deliveries" | "receipts"; id: string; onBack(): void }) {
  const runtime = useAdminRuntime(), api = useExternalIntegrationsApi(), command = useExternalCommand(), text = useExternalText(), labels = useWebhookLabels();
  const epoch = runtime.currentSessionEpoch();
  const record = useQuery({ queryKey: ["external", epoch, "webhook-record", kind, id], queryFn: async ({ signal }) => {
    const active = AbortSignal.any([signal, runtime.currentSessionSignal()]);
    const current = () => !active.aborted && epoch === runtime.currentSessionEpoch() && runtime.getSession().sessionVerified
      && canManageExternalIntegrations(runtime.getSession().user);
    if (!current()) throw new DOMException("Webhook记录读取已失效", "AbortError");
    const result = kind === "deliveries" ? { kind: "delivery" as const, value: await api.delivery(id, active) }
      : { kind: "receipt" as const, value: await api.receipt(id, active) };
    if (!current()) throw new DOMException("Webhook记录读取已失效", "AbortError");
    if (result.value.id !== id) throw new Error("Webhook原记录编号不匹配");
    return result;
  }, refetchOnWindowFocus: false, meta: { liveRefresh: false } });
  const refresh = async () => { await record.refetch({ throwOnError: true }); }, row = record.data?.value;
  const title = text(kind === "deliveries" ? "原投递记录" : "原接收回执", kind === "deliveries" ? "Original delivery" : "Original receipt");
  return <RecordDetailLayout title={title} onBack={onBack} header={actions => <div className={styles.actions}>{actions}</div>}
    actions={<ActionButton variant="secondary" label={text("刷新原记录", "Refresh original record")} onAction={refresh} />}>
    <CommandError value={command.error} />
    <QueryState loading={record.isPending} error={record.error} onRetry={refresh}>
      {row && <ListSection title={title}><RecordFacts items={[
        { key: "id", label: text("记录编号", "Record ID"), value: row.id, wide: true },
        { key: "connection", label: text("原连接编号", "Original connection ID"), value: row.connectionId },
        { key: "version", label: text("原目标版本", "Original target version"), value: row.targetVersion },
        { key: "event", label: text("原事件编号", "Original event ID"), value: row.eventId, wide: true },
        { key: "state", label: text(kind === "deliveries" ? "运输状态" : "业务状态", kind === "deliveries" ? "Transport" : "Business state"), value: labels.state(row.state) }
      ]} /></ListSection>}
      {record.data?.kind === "delivery" && <ListSection title={text("投递与业务结果", "Delivery and business result")}>
        <RecordFacts items={[
          { key: "business", label: text("业务结果", "Business result"), value: labels.state(record.data.value.business) },
          { key: "reason", label: text("最近处理原因", "Latest reason"), value: labels.reason(record.data.value.reason), wide: true },
          { key: "reasonCode", label: text("原因代码", "Reason code"), value: record.data.value.reason },
          { key: "attempt", label: text("已尝试次数", "Attempts made"), value: record.data.value.attempt },
          { key: "http", label: text("最近HTTP状态", "Last HTTP status"), value: record.data.value.lastStatus ?? text("未取得", "Not observed") },
          { key: "next", label: text("下次可尝试时间", "Next attempt time"), value: record.data.value.nextAttemptAt },
          { key: "expiry", label: text("接收时效截止", "Acceptance deadline"), value: record.data.value.expiresAt },
          { key: "receipt", label: text("接收方原回执编号", "Recipient receipt ID"), value: record.data.value.originalReceiptId, wide: true }
        ]} />
        {record.data.value.recovery === "read_original_result" && <ActionButton variant="secondary" label={text("查询原结果", "Read original result")}
          disabled={command.locked || record.isFetching} onAction={() => command.run(() => api.reconcileWebhook(id), refresh)} />}
        {record.data.value.recovery === "bounded_transport_retry" && <Alert type="info" title={text("等待原投递按有限策略推进", "Await the original bounded delivery cycle")}
          description={text("只有已确认未提交的运输失败可沿原键继续。返回出站投递列表显式推进；此详情不会自动发送。", "Only a failure proven unsubmitted can continue under the original key. Advance explicitly from outbound deliveries; this detail never sends automatically.")} />}
      </ListSection>}
      {record.data?.kind === "receipt" && <ListSection title={text("接收与处理", "Receipt and processing")}>
        <RecordFacts items={[
          { key: "delivery", label: text("发送方原投递编号", "Sender delivery ID"), value: record.data.value.deliveryId, wide: true },
          { key: "received", label: text("持久接收时间", "Durably received at"), value: record.data.value.receivedAt },
          { key: "finished", label: text("业务结束时间", "Business finished at"), value: record.data.value.finishedAt }
        ]} />
        {["accepted", "unknown"].includes(record.data.value.state) && <ConfirmAction tone="neutral" disabled={command.locked || record.isFetching}
          label={text(record.data.value.recovery === "read_original_result" ? "核对原结果" : "处理已接收报文", record.data.value.recovery === "read_original_result" ? "Read original result" : "Process received message")}
          onConfirm={() => command.run(() => api.processWebhook(id), refresh)} />}
      </ListSection>}
      {row && <Alert type="info" title={text("报文接收与业务完成分别核对", "Durable receipt and business completion are separate")}
        description={text("编号和版本来自这条原记录，当前连接修改不会改写它。刷新只读取平台原账；查询原结果仍核当前服务和对象权限。超时或取消不能证明可重新发送。", "References and versions belong to this original record, independently of later connection edits. Refresh reads the platform record only; original-result queries still check current service and object authority. Timeout or cancellation never proves it is safe to resend.")} />}
    </QueryState>
  </RecordDetailLayout>;
}
