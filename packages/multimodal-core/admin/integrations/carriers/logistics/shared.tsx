/** 仅消费原Core会话/HTTP/缓存及已注册页面，浏览器不创建服务身份或推断经营权限。 */
import { useState } from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { Alert, Button, QueryState, Select, useCoreRequest } from "@rental-os/platform-admin/core";
import { Table } from "@rental-os/platform-admin/ui";
import { Id } from "../../../../src/enterprise-contracts";
import { LogisticsCatalog, LogisticsChoices, type LogisticsAnchor, type LogisticsBusinessResult, type LogisticsField, type LogisticsRecord, type LogisticsWindow } from "../../../../src/integrations/carrier-logistics/contracts";
import { useCarrierNavigation } from "../shared";
export { destination, permit, useCarrierNavigation } from "../shared";
export const logisticsPath = (enterpriseId: string, connectionId: string) => `/enterprises/${Id.parse(enterpriseId)}/carrier-connections/${Id.parse(connectionId)}/logistics`;
export const kindLabels = { plan: "运输计划", commission: "真实委托", waybill: "运单执行", handover: "双边交接", stay: "场站存储", task: "站内作业", position: "货物位置", movement: "货物移动", binding: "装拆箱", tracking: "货物轨迹", railway_booking: "铁路大宗请车" };
export const familyLabels = { plans: "合同计划／委托", project_plans: "项目计划／货物", waybills: "运单与趟次", handovers: "交接与场站", containers: "箱货与轨迹" };
const businessLabels: Record<LogisticsBusinessResult["state"], string> = { pending_approval: "等待原批准", accepted: "业务已受理", completed: "业务已完成", rejected: "业务已拒绝", unknown: "结果待核", needs_review: "业务待核", unavailable: "原结果不可用" };
const nextLabels: Record<LogisticsBusinessResult["next"], string> = { read_original: "查询原结果", correct_input: "回原业务核对并修正材料", original_approval: "回原审批办理", manual_review: "回原业务人工核对", none: "原收据无后续办理要求" };
export function LogisticsBusinessResultView({ label, value }: { label: string; value: LogisticsBusinessResult | null }) {
  if (!value) return <p>{label}：尚未取得原业务结果。</p>;
  return <><p>{label}：{businessLabels[value.state]}；原规则码：{value.code ?? "未提供"}；原处理要求：{nextLabels[value.next]}。</p>
    <p>原受理时间：{value.acceptedAt ?? "未取得"}；原完成时间：{value.completedAt ?? "未取得"}。</p></>;
}
export function useLogisticsCatalog(enterpriseId: string, connectionId: string) {
  const { request, queryKey } = useCoreRequest();
  return useQuery({ queryKey: [...queryKey, "carrier-logistics-catalog", enterpriseId, connectionId], meta: { liveRefresh: false }, queryFn: async ({ signal }) => {
    const result = LogisticsCatalog.parse(await request(`${logisticsPath(enterpriseId, connectionId)}/catalog`, { signal }));
    if (result.connectionId !== connectionId) throw new Error("原连接目录不符"); return result;
  } });
}
/** 查询外壳在后台刷新时保留子内容；原办理入口只使用已经确认的当前读取。 */
export function confirmedLogisticsRead<Value>(query: Pick<UseQueryResult<Value>, "data" | "error" | "fetchStatus" | "isPlaceholderData" | "isSuccess">) {
  return query.isSuccess && !query.error && query.fetchStatus === "idle" && !query.isPlaceholderData ? query.data : undefined;
}
export function currentLogisticsAllows(catalog: ReturnType<typeof LogisticsCatalog.parse> | undefined, operation: string,
  request: { connectionRevision: number; fields: readonly LogisticsField[] }) {
  return Boolean(catalog && catalog.revision === request.connectionRevision
    && catalog.capabilities.some(value => value.operation === operation && request.fields.every(field => value.fields.includes(field))));
}
export function LogisticsAnchorSelect({ enterpriseId, connectionId, value, onChange, disabled = false }: {
  enterpriseId: string; connectionId: string; value?: LogisticsAnchor; onChange?: (value: LogisticsAnchor | undefined) => void; disabled?: boolean;
}) {
  const { request, queryKey } = useCoreRequest(), [kind, setKind] = useState<"sale" | "commission">(value?.kind ?? "sale"), [offset, setOffset] = useState(0);
  const query = useQuery({ queryKey: [...queryKey, "carrier-logistics-choices", enterpriseId, connectionId, kind, offset], meta: { liveRefresh: false }, queryFn: async ({ signal }) =>
    LogisticsChoices.parse(await request(`${logisticsPath(enterpriseId, connectionId)}/choices`, { signal, params: { kind, offset, limit: 20 } })) });
  const data = query.error ? undefined : query.data, choices = (data?.rows ?? []).map(row => ({ value: row.anchor.id, label: `${row.title} · r${row.anchor.revision}` }));
  if (value && !choices.some(row => row.value === value.id)) choices.push({ value: value.id, label: `${value.id} · r${value.revision}（原选择）` });
  return <><Select aria-label="合同关系" disabled={disabled} value={kind} options={[{ value: "sale", label: "本企业销售合同" }, { value: "commission", label: "本企业真实受托段" }]}
    onChange={next => { setKind(next); setOffset(0); onChange?.(undefined); }} />
    <Select aria-label="原合同或委托" value={value?.id} disabled={disabled || query.isFetching || Boolean(query.error)} options={choices} onChange={id => {
      const row = data?.rows.find(row => row.anchor.id === id); if (!row) throw new Error("原目录已变化，请重新读取"); onChange?.(row.anchor);
    }} />
    <QueryState loading={query.isPending || query.isFetching} error={query.error} onRetry={() => query.refetch({ throwOnError: true })}>{data && <>
      <p>{data.complete ? `当前获权共 ${data.total} 项` : "当前目录超过读取上限，目录不完整；可从原业务页携准确引用进入。"}</p>
      <Button disabled={disabled || query.isFetching || offset === 0} onClick={() => setOffset(value => Math.max(0, value - 20))}>上一页</Button>
      <Button disabled={disabled || query.isFetching || data.rows.length < 20 || data.total !== null && offset + 20 >= data.total} onClick={() => setOffset(value => value + 20)}>下一页</Button>
    </>}</QueryState></>;
}
export function LogisticsWindowSummary({ window }: { window: LogisticsWindow }) {
  const incomplete = window.reason === "booking_source_unavailable"
    ? "存在尚未核定原合同、委托或收据的铁路请车记录，请回原请车单核对；本窗口不提供完整总数或后续分页。"
    : window.reason === "tracking_source_not_connected" ? "原轨迹来源尚未接通，不能据此判断完整轨迹或切换主办。"
      : "请指定原对象或缩小历史窗口，不能据此切换主办。";
  return <Alert type={window.complete ? "info" : "warning"} title={window.complete ? "此持久窗口完整" : "此窗口尚不完整"}
    description={`截止 ${window.cutoffAt}；范围 ${window.from ?? "截止时当前版本"}；获权明细 ${window.total ?? "未知"}；水位 ${window.watermark ?? "未取得"}。${window.complete ? "不证明外部同步完成或原在途清零。" : incomplete}`} />;
}
type TransportEntry = { enterpriseId: string; anchor: LogisticsAnchor };
export function OriginalTransportButton({ row, scope }: { row: Pick<LogisticsRecord, "type" | "id">; scope: TransportEntry }) {
  const { can, navigate } = useCarrierNavigation(), id = Id.safeParse(row.id), { anchor, enterpriseId } = scope;
  if (!id.success) return null;
  if (row.type === "commission" && can("plans:read")) {
    if (anchor.kind === "commission") return row.id === anchor.id
      ? <Button onClick={() => navigate("transport-plans-received", { enterpriseId, recordId: id.data })}>打开原委托</Button> : null;
    return <Button onClick={() => navigate("transport-plans-detail", { enterpriseId, kind: "commission", recordId: id.data })}>打开原委托</Button>;
  }
  const kind = row.type;
  return (kind === "waybill" || kind === "trip") && can("waybills:read")
    ? <Button onClick={() => navigate("waybills-detail", { enterpriseId, kind, recordId: id.data })}>{kind === "trip" ? "打开原趟次" : "打开原运单"}</Button> : null;
}
export function LogisticsRecords({ rows, originalTransport }: { rows: LogisticsRecord[]; originalTransport?: TransportEntry }) {
  return <Table dataSource={rows.map((row, index) => ({ ...row, rowKey: `${row.type}:${row.id}:${row.revision}:${index}` }))} rowKey="rowKey" pagination={false} columns={[
    { title: "原对象", render: (_, row) => <>{row.type}<br />{row.id}</> }, { title: "原修订", dataIndex: "revision" },
    { title: "获权事实", render: (_, row) => <>{Object.entries(row.values).map(([key, value]) => <p key={key}>{key}：{value === null ? "未知／未发生" : String(value)}</p>)}</> },
    ...(originalTransport && rows.some(row => ["commission", "waybill", "trip"].includes(row.type))
      ? [{ title: "原业务", key: "actions", render: (_: unknown, row: LogisticsRecord) => <OriginalTransportButton row={row} scope={originalTransport} /> }]
      : [])
  ]} />;
}
