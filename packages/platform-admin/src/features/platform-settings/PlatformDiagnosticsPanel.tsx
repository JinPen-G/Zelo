/** 当前维护会话的观察时点快照。各层和采样覆盖分别显示，缺证据不推出业务成功。 */
import { useQuery } from "@tanstack/react-query";
import { PLATFORM_DIAGNOSTICS_PERMISSION, type DiagnosticLayer, type DiagnosticObservation,
  type DiagnosticReason, type DiagnosticState, type PlatformDiagnosticSnapshot } from "@rental-os/platform-contracts/diagnostics";
import { useLocale } from "../../app/locale";
import { QueryState } from "../../components/QueryState";
import { ActionButton, Alert, DataTableStatus, DataTableText, ListSection, RecordDetailStack, RecordFacts, Table,
  type DataTableStatusTone } from "../../components/ui";
import { usePlatformPageRuntime } from "./page-runtime";
import { readPlatformDiagnostics } from "./diagnostics-client";

const layerNames = {
  liveness: ["进程", "Process"], readiness: ["就绪", "Readiness"], dependencies: ["依赖", "Dependencies"],
  installation: ["安装", "Installation"], authorization: ["当前维护权限", "Current maintenance access"], business: ["业务", "Business"]
} as const;
const stateNames: Record<DiagnosticState, readonly [string, string]> = {
  available: ["可用", "Available"], degraded: ["降级", "Degraded"], unavailable: ["不可用", "Unavailable"],
  unknown: ["未知", "Unknown"], not_checked: ["尚未检查", "Not checked"], not_applicable: ["不适用", "Not applicable"]
};
const reasonNames: Record<DiagnosticReason, readonly [string, string]> = {
  observed: ["已有观察", "Observed"], not_configured: ["未配置", "Not configured"], not_observed: ["尚未观察", "Not observed"],
  source_unavailable: ["来源不可用", "Source unavailable"], stale: ["观察已过期", "Observation expired"],
  draining: ["正在停止接收", "Draining"], disabled: ["已停用", "Disabled"], access_denied: ["权限不足", "Access denied"],
  selection_unverified: ["安装组合待核对", "Selection unverified"], migration_pending: ["存在待执行迁移", "Migrations pending"],
  migration_incomplete: ["迁移未完成", "Migration incomplete"], initialization_required: ["需要初始化", "Initialization required"],
  original_result_required: ["须核对原业务结果", "Original business result required"],
  host_observation_required: ["需要宿主观察", "Host observation required"], dependency_failed: ["依赖失败", "Dependency failed"]
};
const evidenceNames: Record<DiagnosticLayer["evidence"], readonly [string, string]> = {
  process: ["进程观察", "Process"], original_installation: ["原安装记录", "Original installation"],
  database_connection: ["数据库连接", "Database connection"], current_principal: ["当前主体", "Current principal"],
  host: ["宿主观察", "Host"], none: ["尚无证据", "No evidence"]
};
const observationNames: Record<DiagnosticObservation["state"], readonly [string, string]> = {
  succeeded: ["成功", "Succeeded"], failed: ["失败", "Failed"], rejected: ["已拒绝", "Rejected"],
  pending: ["处理中", "Pending"], unknown: ["未知", "Unknown"]
};
const layerTone = (state: DiagnosticState): DataTableStatusTone => state === "available" ? "success"
  : state === "unavailable" ? "error" : state === "degraded" ? "warning" : "neutral";

export function PlatformDiagnosticsPanel() {
  const { locale } = useLocale(), en = locale === "en-US";
  const text = (zh: string, english: string) => en ? english : zh;
  const { request, epoch, isCurrent } = usePlatformPageRuntime("saas", PLATFORM_DIAGNOSTICS_PERMISSION);
  const query = useQuery({ queryKey: ["platform-diagnostics", epoch],
    queryFn: ({ signal }) => readPlatformDiagnostics(request, signal), retry: false,
    refetchOnWindowFocus: false, refetchOnReconnect: false, refetchInterval: false,
    staleTime: 0, gcTime: 0, meta: { liveRefresh: false } });
  const refresh = async () => {
    if (!isCurrent()) throw new Error("diagnostic_maintenance_access_expired");
    await query.refetch({ throwOnError: true });
  };
  // QueryState normally retains old data on transient errors. A diagnostic snapshot must instead
  // become unavailable until an explicit read succeeds; it is not a live health assertion.
  const error = query.error ? new Error("diagnostic_read_unconfirmed") : undefined;
  return <ListSection title={text("运行诊断", "Runtime diagnostics")} extra={
    <ActionButton variant="secondary" label={text("刷新诊断", "Refresh diagnostics")} pending={query.isFetching} onAction={refresh} />
  }><QueryState loading={query.isPending} error={error} onRetry={refresh} transitionKey={String(epoch)}>
    {!error && query.data && <DiagnosticSnapshot snapshot={query.data} en={en} />}
  </QueryState></ListSection>;
}

function DiagnosticSnapshot({ snapshot, en }: { snapshot: PlatformDiagnosticSnapshot; en: boolean }) {
  const text = (zh: string, english: string) => en ? english : zh;
  const name = (value: readonly [string, string]) => value[en ? 1 : 0];
  const missing = text("未观察", "Not observed");
  const time = (value: string | null) => value === null ? missing : value;
  const duration = (value: number | null) => value === null ? missing : `${value} ms`;
  const runtime = snapshot.runtimeSettings;
  // One original object can have several observations sharing a correlation ID.
  const observations = snapshot.observations.map((item, index) => ({ ...item,
    sampleKey: `${snapshot.instanceId}:${snapshot.observedAt}:${index}` }));
  return <RecordDetailStack>
    <Alert type="info" showIcon title={text("以下为观察时点的状态；需要当前结果时请刷新。", "These states describe the observation time. Refresh to obtain a new snapshot.")}
      description={text("进程运行不代表依赖或业务成功；业务结果仍须在原记录中核对。", "A running process does not prove dependencies or business success. Check business outcomes in their original records.")} />
    <RecordFacts items={[
      { key: "observed", label: text("快照时间（UTC）", "Snapshot time (UTC)"), value: snapshot.observedAt },
      { key: "version", label: text("底座版本", "Platform version"), value: snapshot.source.version ?? missing },
      { key: "commit", label: text("源码提交", "Source commit"), value: snapshot.source.commit ?? missing, wide: true },
      { key: "selection", label: text("安装组合摘要", "Selection digest"), value: snapshot.source.selectionSha256 ?? missing, wide: true }
    ]} />
    <ListSection title={text("分层状态", "Layered status")}><Table<DiagnosticLayer> rowKey="layer" dataSource={snapshot.layers} pagination={false} onRefresh={null} columns={[
      { dataIndex: "layer", title: text("层级", "Layer"), render: (_, row) => name(layerNames[row.layer]) },
      { key: "state", title: text("状态", "State"), render: (_, row) => <DataTableStatus tone={layerTone(row.state)}>{name(stateNames[row.state])}</DataTableStatus> },
      { key: "reason", title: text("依据", "Evidence"), render: (_, row) => <DataTableText primary={name(reasonNames[row.reason])} secondary={name(evidenceNames[row.evidence])} /> },
      { key: "time", title: text("观察时间（UTC）", "Observed at (UTC)"), render: (_, row) => time(row.observedAt) }
    ]} /></ListSection>
    <ListSection title={text("采样范围", "Sample coverage")}><RecordFacts items={[
      { key: "enabled", label: text("采样", "Sampling"), value: snapshot.policy.enabled ? text("已启用", "Enabled") : text("已停用", "Disabled") },
      { key: "rate", label: text("采样率", "Sample rate"), value: `${snapshot.policy.sampleRate * 100}%` },
      { key: "started", label: text("进程开始时间（UTC）", "Process started (UTC)"), value: snapshot.coverage.startedAt },
      { key: "retained", label: text("保留起点（UTC）", "Retained from (UTC)"), value: snapshot.coverage.retainedFrom },
      { key: "retention", label: text("保留时长", "Retention"), value: duration(snapshot.policy.retentionMs) },
      { key: "capacity", label: text("进程采样容量", "Process sample capacity"), value: snapshot.policy.maxEntries },
      { key: "dropped", label: text("已丢弃样本", "Dropped samples"), value: snapshot.coverage.dropped ?? missing },
      { key: "returned", label: text("本次返回样本", "Returned samples"), value: snapshot.observations.length },
      { key: "truncated", label: text("本次结果截断", "Response truncated"), value: snapshot.coverage.truncated ? text("是", "Yes") : text("否", "No") }
    ]} /><p>{text("这里只包含当前进程的有限采样，最多返回200条，不代表全平台请求或任务总量。", "This is a bounded sample from the current process, with at most 200 entries. It is not a platform-wide request or task total.")}</p></ListSection>
    <ListSection title={text("脱敏观察", "Redacted observations")}><Table<DiagnosticObservation & { sampleKey: string }> rowKey="sampleKey" dataSource={observations} onRefresh={null}
      locale={{ emptyText: text("本次没有采样记录，不能据此判断没有请求或任务。", "No samples were returned. This does not prove there were no requests or tasks.") }} columns={[
        { key: "operation", title: text("观察项", "Observation"), render: (_, row) => <DataTableText primary={row.operation} secondary={row.kind} /> },
        { key: "state", title: text("结果", "Outcome"), render: (_, row) => <DataTableText primary={name(observationNames[row.state])} secondary={row.error === "none" ? undefined : row.error} /> },
        { key: "duration", title: text("耗时", "Duration"), render: (_, row) => <DataTableText primary={duration(row.durationMs)} secondary={row.slow ? text("超过慢观察阈值", "Above slow threshold") : undefined} /> },
        { key: "count", title: text("原账观察数量", "Observed ledger count"), render: (_, row) => row.count === null ? missing : `${row.countCoverage === "lower_bound" ? "≥ " : ""}${row.count}` },
        { key: "age", title: text("最老等待", "Oldest wait"), render: (_, row) => duration(row.oldestAgeMs) },
        { dataIndex: "observedAt", title: text("观察时间（UTC）", "Observed at (UTC)") },
        { key: "reference", title: text("脱敏关联", "Redacted correlation"), render: (_, row) => <DataTableText primary={row.correlationId} secondary={row.parentId ?? undefined} /> }
      ]} /></ListSection>
    <ListSection title={text("生效运行配置", "Effective runtime settings")}>{runtime ? <RecordFacts items={[
      { key: "source", label: text("数据库配置来源", "Database settings source"), value: runtime.database.source === "startup_configuration" ? text("启动配置", "Startup configuration") : missing },
      { key: "connectionLimit", label: text("连接池上限", "Connection limit"), value: runtime.database.connectionLimit ?? missing },
      { key: "poolTimeout", label: text("连接池等待（秒）", "Pool wait (seconds)"), value: runtime.database.poolTimeoutSeconds ?? missing },
      { key: "connectTimeout", label: text("连接超时（秒）", "Connect timeout (seconds)"), value: runtime.database.connectTimeoutSeconds ?? missing },
      { key: "maxWait", label: text("诊断事务等待", "Diagnostic transaction wait"), value: duration(runtime.diagnosticTransaction.maxWaitMs) },
      { key: "timeout", label: text("诊断事务期限", "Diagnostic transaction timeout"), value: duration(runtime.diagnosticTransaction.timeoutMs) },
      { key: "worker", label: text("任务调度", "Dispatch"), value: runtime.worker.state === "manual_only" ? text("仅手动推进", "Manual advance only") : text("需要宿主观察", "Host observation required") },
      { key: "concurrency", label: text("调度并发", "Worker concurrency"), value: runtime.worker.concurrency ?? missing },
      { key: "batch", label: text("调度批次上限", "Worker batch limit"), value: runtime.worker.dueBatchLimit ?? missing }
    ]} /> : <p>{text("宿主未提供运行配置观察。", "The host did not supply runtime settings.")}</p>}
      <p>{text("未提供的驱动默认值保持未观察；配置变更须经原部署流程重启生效。", "Unspecified driver defaults remain unobserved. Configuration changes require a restart through the original deployment procedure.")}</p>
    </ListSection>
  </RecordDetailStack>;
}
