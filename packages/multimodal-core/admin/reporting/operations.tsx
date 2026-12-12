/** 一个运营查询工作台消费原分页和字段投影；独立运营权限不借政府统计入口。 */
import { useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import { Alert, CorePage, DataTableText, Form, Input, Select, UnsavedChangesGuard, useCoreForm, useCoreRequest } from "@rental-os/platform-admin/core";
import { FormSection, RecordFacts } from "@rental-os/platform-admin/ui";
import { columnRole, MultimodalList, RowAction, RowActions, shortAt, ShortCode, StatusPill, TabularText } from "../list-ui";
import { OperationsDataset, OperationsQuery, OperationsResult, OperationsStatisticsQuery, OperationsStatisticsResult, type OperationsRow, type OperationsStatisticRow } from "../../src/reporting/operations/contracts";
import { MetricId, ReportMode } from "../../src/reporting/contracts";
import { at, permit, useReportingNavigation } from "./shared";
const labels: Record<OperationsDataset, string> = { enterprises: "企业", customers: "货主", relationships: "成员与合作关系", projects: "运输项目", contracts: "合同", waybills: "运单",
  cargo: "货物", exceptions: "异常", charges: "实际费用", movements: "款项", refunds: "退款", invoice_requests: "开票申请", invoice_books: "真实票据",
  payment_orders: "付款总单", payment_allocations: "受益分配", support: "客服事项", integrations: "业务接口", automation: "自动经营" };
const fieldLabels: Record<string, string> = { name: "名称", business_kind: "业务类型", business_id: "原业务", project_id: "项目", transaction_mode: "交易模式", direction: "方向",
  currency: "币种", amount: "原记录金额", net: "未税金额", tax: "税额", counterparty_id: "对方主体", document_id: "票据", colour: "票色", movement_id: "原款项",
  payment_order_id: "付款总单", item_count: "明细数", occurred_at: "发生时间", due_at: "到期时间", created_at: "创建时间", channel_status: "渠道", source_version: "原依据版本" };
const metricLabels: Record<string, string> = { orders_created: "新增订单", orders_completed: "完成订单", orders_in_transit: "在途订单", orders_waiting: "待运订单", duration_trend: "运输时长趋势",
  region_ranking: "区域排行", order_map: "订单区域", orders_trend: "订单趋势", latest_orders: "最新订单", first_received_weight: "首接货量", freight_publications: "货源发布",
  route_adoptions: "线路采用", online_deals: "线上成交", regional_weight: "区域货量", revenue: "已确认收入", receivables: "待收余额", gross_margin: "业务毛利率",
  net_profit: "完整期间净利润", revenue_share: "收入占比", year_over_year: "收入同比", taxes: "实际税费", revenue_trend: "收入趋势", regional_revenue: "区域收入" };
type Values = { mode: "records" | "statistics"; dataset: OperationsDataset; enterpriseId?: string; recordId?: string; metric: OperationsStatisticsQuery["metric"];
  section: OperationsStatisticsQuery["section"]; from: string; until: string; cutoff: string; timeZone: string; customerId?: string; routeId?: string; transportMode?: string;
  region?: string; comparisonFrom?: string; comparisonUntil?: string };
export function ReportingOperationsPage() {
  const { params } = useReportingNavigation(), { request, queryKey } = useCoreRequest(), [form] = Form.useForm<Values>();
  const [target, setTarget] = useState<OperationsQuery>(), [selected, setSelected] = useState<OperationsRow>();
  const [statisticsTarget, setStatisticsTarget] = useState<OperationsStatisticsQuery>(), [selectedStatistic, setSelectedStatistic] = useState<OperationsStatisticRow>();
  const mode = Form.useWatch("mode", form) ?? (params.mode === "statistics" ? "statistics" : "records");
  const editor = useCoreForm({ form, permissions: permit("platform-operations:read"), onSave: async value => {
    if (value.mode === "statistics") {
      const filter = { customerId: value.customerId || undefined, routeId: value.routeId || undefined, mode: value.transportMode || undefined, region: value.region || undefined };
      const next = OperationsStatisticsQuery.parse({ kind: "statistics", enterpriseId: value.enterpriseId || null, metric: value.metric, section: value.section,
        report: { from: value.from, until: value.until, timeZone: value.timeZone, cutoff: value.cutoff, filter,
          comparison: value.comparisonFrom || value.comparisonUntil ? { from: value.comparisonFrom, until: value.comparisonUntil, timeZone: value.timeZone } : null } });
      setSelectedStatistic(undefined); setStatisticsTarget(next); setTarget(undefined);
    } else {
      const next = OperationsQuery.parse({ dataset: value.dataset, enterpriseId: value.enterpriseId || null, recordId: value.recordId || null, offset: 0, limit: 20 });
      setSelected(undefined); setTarget(next); setStatisticsTarget(undefined);
    }
  } });
  const key = [...queryKey, "operations-original-records", target], query = useQuery({ queryKey: key, meta: { liveRefresh: false }, enabled: Boolean(target), queryFn: async ({ signal }) =>
    OperationsResult.parse(await request("/reporting/operations/query", { method: "post", data: target, signal, retryAuthentication: false })) });
  const selectedCurrent = !query.error && !query.isFetching ? query.data?.rows.find(row => row.id === selected?.id && row.enterpriseId === selected.enterpriseId) : undefined;
  const statisticKey = [...queryKey, "operations-period-statistics", statisticsTarget], statistics = useQuery({ queryKey: statisticKey, meta: { liveRefresh: false }, enabled: Boolean(statisticsTarget), queryFn: async ({ signal }) =>
    OperationsStatisticsResult.parse(await request("/reporting/operations/statistics", { method: "post", data: statisticsTarget, signal, retryAuthentication: false })) });
  const statisticCurrent = !statistics.error && !statistics.isFetching ? statistics.data : undefined;
  const selectedStatisticCurrent = statisticCurrent?.rows.find(row => row.key === selectedStatistic?.key);
  return <Form form={form} layout="vertical" initialValues={{ mode: params.mode === "statistics" ? "statistics" : "records",
    dataset: OperationsDataset.safeParse(params.dataset).success ? params.dataset : "charges", enterpriseId: params.enterpriseId,
    metric: MetricId.safeParse(params.metric).success ? params.metric : "revenue", section: "sources" }} {...editor.formProps}>
    <UnsavedChangesGuard dirty={editor.dirty} busy={editor.busy} /><CorePage title="运营业务查询" actions={[
      { id: "query", kind: "save", label: mode === "statistics" ? "查询期间指标" : "查询原业务", emphasis: "primary", form, onSave: editor.submit, permissions: permit("platform-operations:read") }
    ]}>
      {Boolean(editor.error) && <Alert type="error" title="查询条件未通过" description={editor.error instanceof Error ? editor.error.message : "请核对查询条件"} />}
      <FormSection title="查询范围"><Form.Item name="mode" label="查询方式"><Select options={[{ value: "records", label: "当前原记录" }, { value: "statistics", label: "期间指标与原来源" }]} /></Form.Item>
        <Form.Item name="enterpriseId" label="企业编号（留空查询当前授权企业）"><Input /></Form.Item>
        {mode === "records" && <><Form.Item name="dataset" label="数据集" rules={[{ required: true }]}><Select options={OperationsDataset.options.map(value => ({ value, label: labels[value] }))} /></Form.Item>
          <Form.Item name="recordId" label="原记录编号（可选）"><Input /></Form.Item></>}
      </FormSection>
      {mode === "statistics" && <FormSection title="原统计口径">
        <Form.Item name="metric" label="指标" rules={[{ required: true }]}><Select options={MetricId.options.map(value => ({ value, label: metricLabels[value] }))} /></Form.Item>
        <Form.Item name="section" label="明细方式"><Select options={[{ value: "sources", label: "原组成记录" }, { value: "groups", label: "原分组汇总" }]} /></Form.Item>
        {[["from", "开始时间（含时区）"], ["until", "结束时间（不含）"], ["cutoff", "来源截止时间"], ["timeZone", "业务时区"]].map(([name, label]) =>
          <Form.Item key={name} name={name} label={label} rules={[{ required: true }]}><Input /></Form.Item>)}
        {[["customerId", "客户编号"], ["routeId", "线路编号"], ["region", "区域"], ["comparisonFrom", "同比期间开始（可选）"], ["comparisonUntil", "同比期间结束（可选）"]].map(([name, label]) =>
          <Form.Item key={name} name={name} label={label}><Input /></Form.Item>)}
        <Form.Item name="transportMode" label="运输方式"><Select allowClear options={ReportMode.options.map(value => ({ value, label: { road: "公路", rail: "铁路", water: "水运", air: "航空", transfer: "中转" }[value] }))} /></Form.Item>
      </FormSection>}
      {mode === "records" && target && <MultimodalList<OperationsRow> query={query} queryKey={key} rowKey={row => `${row.enterpriseId}:${row.dataset}:${row.id}`} caption="当前原记录" pagination={{ offset: target.offset, limit: target.limit,
        onChange: (offset, limit) => { setSelected(undefined); setTarget({ ...target, offset, limit: Math.min(50, limit) }); } }} columns={[
        { title: "原对象", key: "record", ...columnRole.primary(220), render: (_, row) => <DataTableText primary={row.fields.find(field => field.code === "name")?.value ?? row.id} secondary={<ShortCode value={row.id} />} /> },
        { title: "所属企业", dataIndex: "enterpriseId", ...columnRole.code(152), render: value => <ShortCode value={value} /> },
        { title: "状态", dataIndex: "state", ...columnRole.status(104), render: value => <StatusPill tone="neutral">{value}</StatusPill> },
        { title: "版本", dataIndex: "revision", ...columnRole.compact(76), render: value => <TabularText>v{value}</TabularText> },
        { title: "原更新时间", dataIndex: "sourceUpdatedAt", ...columnRole.dateTime(148), render: value => <TabularText>{value ? shortAt(value) : "来源未提供"}</TabularText> },
        { title: "操作", ...columnRole.actions(112), render: (_, row) => <RowActions><RowAction onClick={() => setSelected(row)}>查看获权字段</RowAction></RowActions> }
      ]} />}
      {mode === "records" && target && query.data && !query.error && !query.isFetching && <RecordFacts items={[{ key: "scope", label: "当前范围", value: `运营独立授权 · ${query.data.scope.enterpriseCount} 家企业` },
        { key: "observed", label: "读取时间", value: at(query.data.scope.observedAt) }, { key: "source", label: "来源时间", value: query.data.sourceUpdatedAt ? at(query.data.sourceUpdatedAt) : "来源未提供" },
        { key: "meaning", label: "口径", value: query.data.meaning, wide: true }]} />}
      {mode === "records" && target && !query.error && !query.isFetching && query.data?.missing.length ? <Alert type="warning" title="来源缺项" description={query.data.missing.join("；")} /> : null}
      {mode === "records" && target && selectedCurrent && <FormSection title="当前获权原字段"><RecordFacts items={selectedCurrent.fields.map(field => ({ key: field.code, label: fieldLabels[field.code] ?? field.code, value: field.value ?? "未提供" }))} /></FormSection>}
      {mode === "statistics" && statisticsTarget && <>
        {statisticCurrent && <RecordFacts items={[{ key: "metric", label: statisticCurrent.metric.label, value: statisticCurrent.metric.value === null ? "未核实完整" : `${statisticCurrent.metric.value} ${statisticCurrent.metric.unit}` },
          { key: "basis", label: "统计口径", value: statisticCurrent.metric.timeBasis, wide: true }, { key: "scope", label: "独立运营范围", value: `${statisticCurrent.scope.enterpriseCount} 家企业` },
          { key: "period", label: "期间", value: `${at(statisticsTarget.report.from)} 至 ${at(statisticsTarget.report.until)}（不含）` }, { key: "zone", label: "业务时区", value: statisticsTarget.report.timeZone },
          { key: "cutoff", label: "来源截止", value: at(statisticsTarget.report.cutoff) }, { key: "read", label: "读取时间", value: at(statisticCurrent.scope.observedAt) },
          { key: "sourceTime", label: "统一来源更新时间", value: statisticCurrent.sourceUpdatedAt ? at(statisticCurrent.sourceUpdatedAt) : "原来源未提供" }]} />}
        <MultimodalList<OperationsStatisticRow> query={statistics} queryKey={statisticKey} rowKey="key" caption="期间指标明细" pagination={{ offset: statisticsTarget.offset, limit: statisticsTarget.limit,
          onChange: (offset, limit) => { setSelectedStatistic(undefined); setStatisticsTarget({ ...statisticsTarget, offset, limit: Math.min(50, limit) }); } }} columns={[
          { title: "组成", dataIndex: "label", ...columnRole.primary(220) },
          { title: "原指标值", dataIndex: "value", ...columnRole.money(140), render: (value, row) => <TabularText>{value === null ? "未核实完整" : `${value} ${row.unit}`}</TabularText> },
          { title: "原发生时间", dataIndex: "at", ...columnRole.dateTime(148), render: value => <TabularText>{value ? shortAt(value) : "不适用或未提供"}</TabularText> },
          { title: "操作", ...columnRole.actions(104), render: (_, row) => <RowActions><RowAction onClick={() => setSelectedStatistic(row)}>查看原版本</RowAction></RowActions> }
        ]} />
        {statisticCurrent?.missing.length ? <Alert type="warning" title="原统计缺项" description={statisticCurrent.missing.join("；")} /> : null}
        {selectedStatisticCurrent && <FormSection title="原组成依据"><RecordFacts items={[
          { key: "referenceCount", label: "原引用总数", value: `${selectedStatisticCurrent.referenceCount}（本次显示${selectedStatisticCurrent.references.length}条）` },
          { key: "factCount", label: "原事实总数", value: `${selectedStatisticCurrent.factCount}（本次显示${selectedStatisticCurrent.facts.length}条）` },
          ...selectedStatisticCurrent.references.map((reference, i) => ({ key: `reference:${i}`, label: `${reference.kind} · ${reference.enterpriseId}`, value: `${reference.id} / ${reference.version}` })),
          ...selectedStatisticCurrent.facts.map((fact, i) => ({ key: `fact:${i}`, label: fact.label, value: fact.value ?? "未提供" }))
        ]} /></FormSection>}
      </>}
    </CorePage></Form>;
}
export function reportingOperationsPages(): CoreAdminContribution<ComponentType>["pages"] {
  return [{ id: "reporting-operations", path: "/reporting/operations", title: "运营业务查询", menu: { order: 8 }, permissions: permit("platform-operations:read"), component: ReportingOperationsPage }];
}
