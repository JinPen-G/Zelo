/** 报表显示原Core值、时间口径及可追溯组成行；缺项不会渲染为零或虚构图形。 */
import { Alert, Button, ListSection, Table } from "@rental-os/platform-admin/core";
import { RecordDetailStack, RecordFacts } from "@rental-os/platform-admin/ui";
import type { ReportOutput } from "../../src/reporting/contracts";
import { useReportingNavigation } from "./shared";
import { ReportingChart } from "./charts";
export function ReportingOutput({ value }: { value: ReportOutput }) {
  const { navigate } = useReportingNavigation();
  return <RecordDetailStack>
    <ListSection title="数据范围与口径"><RecordFacts items={[{ key: "period", label: "统计区间", value: `${value.query.from} 至 ${value.query.until}` },
      { key: "zone", label: "业务时区", value: value.query.timeZone }, { key: "cutoff", label: "来源截止", value: value.query.cutoff },
      { key: "enterprises", label: "企业范围", value: value.scope.enterpriseIds.join("、"), wide: true }]} />
      {value.missing.length > 0 && <Alert type="warning" title="数据尚不完整" description={value.missing.join("；")} />}</ListSection>
    <ListSection title="项目、对客合同与实际联运"><RecordFacts items={[
      { key: "projects", label: "期间生效合同涉及的去重项目", value: value.orderComposition.projectCount ?? "待核" },
      { key: "contracts", label: "期间生效且当前有效对客合同", value: value.orderComposition.contractCount ?? "待核" },
      { key: "online", label: "在线成交合同", value: value.orderComposition.onlineContractCount ?? "待核" },
      { key: "offline", label: "已核线下补录合同", value: value.orderComposition.offlineContractCount ?? "待核" },
      { key: "onlineAmount", label: "在线合同金额", value: value.orderComposition.onlineContractGross === null ? "待核" : `CNY ${value.orderComposition.onlineContractGross}` },
      { key: "offlineAmount", label: "线下补录合同金额", value: value.orderComposition.offlineContractGross === null ? "待核" : `CNY ${value.orderComposition.offlineContractGross}` },
      { key: "gross", label: "客户成交额（非实收）", value: value.orderComposition.effectiveGross === null ? "待核" : `CNY ${value.orderComposition.effectiveGross}` },
      { key: "actual", label: "已实际发生至少两种运输方式", value: value.orderComposition.actualMultimodal ?? "待核" },
      { key: "planned", label: "计划联运但尚未实际实现", value: value.orderComposition.plannedMultimodalOnly ?? "待核" },
      { key: "single", label: "当前仅实际发生一种运输方式", value: value.orderComposition.singleMode ?? "待核" },
      { key: "unknown", label: "尚无实际运输方式", value: value.orderComposition.actualModeUnknown ?? "待核" },
      { key: "cancelled", label: "期间生效后已取消", value: value.orderComposition.cancelled ?? "待核" }, { key: "terminated", label: "期间生效后已终止", value: value.orderComposition.terminated ?? "待核" }
    ]} />{value.orderComposition.missing.length > 0 && <Alert type="warning" title="项目与合同统计缺项" description={value.orderComposition.missing.join("；")} />}</ListSection>
    {value.metrics.map(metric => <ListSection key={metric.id} title={metric.label}>
      <RecordFacts items={[{ key: "value", label: "当前值", value: metric.value === null ? "待核或见组成明细" : `${metric.value} ${metric.unit}` },
        { key: "basis", label: "时间口径", value: metric.timeBasis, wide: true }]} />
      {metric.missing.length > 0 && <Alert type="warning" title="指标缺项" description={metric.missing.join("；")} />}
      <ReportingChart metric={metric} aggregates={value.aggregates} query={value.query} />
      {value.aggregates.some(row => row.metricId === metric.id) && <Table rowKey="key" dataSource={value.aggregates.filter(row => row.metricId === metric.id)} pagination={{ pageSize: 10 }} columns={[
        { title: "按业务时区或地区归集", dataIndex: "label" }, { title: "汇总值", key: "value", render: (_, row) => row.value === null ? "待核" : `${row.value} ${row.unit}` },
        { title: "组成条数", dataIndex: "samples" }, { title: "缺项", dataIndex: "missing", render: missing => missing.join("；") },
        { title: "原记录", key: "source", render: (_, row) => row.references.map(reference => <Button key={`${reference.enterpriseId}:${reference.kind}:${reference.id}:${reference.version}`}
          onClick={() => navigate("reporting-reference", { enterpriseId: reference.enterpriseId, kind: reference.kind, recordId: reference.id, version: reference.version })}>查看原记录</Button>) }
      ]} />}
      <Table rowKey="key" dataSource={metric.rows} pagination={{ pageSize: 10 }} columns={[{ title: "组成记录", dataIndex: "label" },
        { title: "原值", key: "amount", render: (_, row) => row.value === null ? "待核" : `${row.value} ${row.unit}` }, { title: "时间", dataIndex: "at" }, { title: "区域", dataIndex: "region" },
        { title: "依据", key: "facts", render: (_, row) => row.facts.map(item => `${item.label}：${item.value ?? "待核"}`).join("；") },
        { title: "原记录", key: "source", render: (_, row) => row.references.map(reference => <Button key={`${reference.enterpriseId}:${reference.kind}:${reference.id}:${reference.version}`} onClick={() => navigate("reporting-reference", {
          enterpriseId: reference.enterpriseId, kind: reference.kind, recordId: reference.id, version: reference.version })}>查看{reference.kind}</Button>) }
      ]} /></ListSection>)}
    <ListSection title="四方式与中转能力"><Table rowKey={row => `${row.mode}:${row.resourceId}:${row.unit}:${row.window.from}`} dataSource={value.capacities} pagination={{ pageSize: 10 }} columns={[
      { title: "方式", dataIndex: "mode" }, { title: "资源", dataIndex: "resourceId" }, { title: "单位", dataIndex: "unit" }, { title: "扣停用后额定能力", dataIndex: "supply", render: value => value ?? "待核" },
      { title: "确认占用", dataIndex: "occupied", render: value => value ?? "待核" }, { title: "利用率", dataIndex: "utilization", render: value => value === null ? "不计算" : `${value}%` },
      { title: "缺项", dataIndex: "missing", render: value => value.join("；") }
    ]} /></ListSection>
    <ListSection title="共享趟次空载与实际消耗"><Table rowKey="mode" dataSource={value.trips} pagination={false} columns={[
      { title: "运输方式", dataIndex: "mode" }, { title: "期间已结束趟次", dataIndex: "finishedTrips" }, { title: "装载可核趟次", dataIndex: "verifiedLoadingTrips" },
      { title: "全程空载趟次", dataIndex: "emptyTrips" }, { title: "空载趟次率", dataIndex: "emptyTripRate", render: amount => amount === null ? "无可比数据" : `${amount}%` },
      { title: "装载未齐趟次", dataIndex: "unknownLoadingTrips" }, { title: "可核空驶里程", dataIndex: "knownEmptyDistanceKm", render: amount => amount === null ? "待核" : `${amount}公里` },
      { title: "原单位实际消耗", key: "consumption", render: (_, row) => row.consumption.map(value => `${value.quantity ?? "待核"} ${value.unit}`).join("；") },
      { title: "缺项", dataIndex: "missing", render: missing => missing.join("；") },
      { title: "原趟次", key: "references", render: (_, row) => row.references.map(reference => <Button key={reference.id} onClick={() => navigate("reporting-reference", { enterpriseId: reference.enterpriseId, kind: reference.kind, recordId: reference.id, version: reference.version })}>查看原趟次</Button>) }
    ]} /></ListSection>
    <ListSection title="分段与中转周期报告"><Table rowKey="key" dataSource={[...value.modeRows, ...value.transferRows]} pagination={{ pageSize: 10 }} columns={[
      { title: "原任务", dataIndex: "label" }, { title: "处理量", key: "value", render: (_, row) => row.value === null ? "待核" : `${row.value} ${row.unit}` },
      { title: "实际时点", dataIndex: "at" }, { title: "时效、容量及消耗", key: "facts", render: (_, row) => row.facts.map(item => `${item.label}：${item.value ?? "待核"}`).join("；") }
    ]} /></ListSection>
    <ListSection title="司机与承运商绩效"><Table rowKey={row => `${row.enterpriseId}:${row.subjectKind}:${row.subjectId}`} dataSource={value.performance} pagination={{ pageSize: 10 }} columns={[
      { title: "企业", dataIndex: "enterpriseId" }, { title: "对象", dataIndex: "subjectId" }, { title: "类型", dataIndex: "subjectKind" }, { title: "样本数", dataIndex: "sampleCount" },
      { title: "准时率", dataIndex: "onTimeRate", render: value => value === null ? "待核" : `${value}%` }, { title: "完成率", dataIndex: "completionRate", render: value => value === null ? "待核" : `${value}%` },
      { title: "已核安全事件", dataIndex: "confirmedSafetyEvents" }, { title: "已核货损", dataIndex: "confirmedDamageEvents" }, { title: "平均评价", dataIndex: "averageRating" },
      { title: "综合分", dataIndex: "weightedScore", render: value => value ?? "待核" }, { title: "权重与缺项", key: "weights", render: (_, row) => `${row.weights ? JSON.stringify(row.weights) : "尚未配置权重"} ${row.missing.join("；")}` }
    ]} /></ListSection>
  </RecordDetailStack>;
}
