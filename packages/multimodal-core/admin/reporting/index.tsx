/** 报表模块级页面贡献，原宿主负责注册；企业财务与政府监管沿同一定义、不同当前数据范围。 */
import { useEffect, useRef, useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import { EnterprisePage, type Enterprise } from "@rental-os/multimodal-core/contracts";
import { Button, CoreList, CorePage, DataTableText, QueryState, useCoreRequest } from "@rental-os/platform-admin/core";
import { RecordDetailLayout } from "@rental-os/platform-admin/ui";
import { PerformancePolicyPage, PerformanceReviewPage, PeriodPage as PeriodDataPage, ReportExportSchema, ReportPage, ReportSnapshotSchema, SupervisionCasePage,
  type PerformancePolicy, type PerformanceReview, type PeriodData, type ReportSnapshot, type SupervisionCase } from "../../src/reporting/contracts";
import { PeriodPage } from "./period";
import { ReportingWorkspace } from "./workspace";
import { ReportingOutput } from "./view";
import { ReportingReferencePage } from "./reference";
import { ReportingGovernancePage } from "./governance";
import { reportingOperationsPages } from "./operations";
import { operationsCasePages } from "./operations-cases";
import { at, destination, permit, reportPath, supervisionStateLabels, useReportingNavigation, type ReportingAdminContext } from "./shared";
export type { ReportingAdminContext } from "./shared";
function Home() {
  const { request, queryKey } = useCoreRequest(), { navigate } = useReportingNavigation(), [offset, setOffset] = useState(0), [limit, setLimit] = useState(20);
  const key = [...queryKey, "reporting-enterprises", offset, limit], query = useQuery({ queryKey: key, queryFn: async ({ signal }) => EnterprisePage.parse(await request("/enterprise-pages", { params: { offset, limit }, signal })) });
  return <CorePage><CoreList<Enterprise> query={query} queryKey={key} rowKey="id" pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }} columns={[
    { title: "企业", key: "title", render: (_, row) => <DataTableText primary={row.legalName} secondary={row.creditCode} /> },
    { title: "操作", key: "action", render: (_, row) => <Button onClick={() => navigate("reporting-workspace", { enterpriseId: row.id })}>统计与期间资料</Button> }
  ]} /></CorePage>;
}
function Records() {
  const { params, navigate } = useReportingNavigation(), { enterpriseId, kind } = params, { request, queryKey } = useCoreRequest(), [offset, setOffset] = useState(0), [limit, setLimit] = useState(20);
  const key = [...queryKey, "reporting-records", enterpriseId, kind, offset, limit];
  type Row = PeriodData | ReportSnapshot | SupervisionCase | PerformancePolicy | PerformanceReview;
  const definitions = { periods: { title: "期间损益资料", schema: PeriodDataPage }, reports: { title: "周期报告", schema: ReportPage },
    "supervision-cases": { title: "监管说明事项", schema: SupervisionCasePage }, "performance-policies": { title: "企业绩效权重", schema: PerformancePolicyPage },
    "performance-reviews": { title: "绩效奖励与改进确认", schema: PerformanceReviewPage } };
  const definition = definitions[kind as keyof typeof definitions];
  const query = useQuery<{ rows: Row[]; total: number }>({ queryKey: key, queryFn: async ({ signal }) => {
    if (!definition) throw new Error("报表记录类型无效"); return definition.schema.parse(await request(reportPath(enterpriseId, kind), { params: { offset, limit }, signal }));
  } });
  return <CorePage title={definition?.title ?? "报表记录"} actions={[{ id: "back", kind: "navigate", label: "返回统计", slot: "navigation", to: destination("reporting-workspace", { enterpriseId }) },
    ...(kind === "periods" ? [{ id: "create", kind: "navigate" as const, label: "录入或导入期间数据", to: destination("reporting-period", { enterpriseId, recordId: "new" }), permissions: permit("reporting:period") }]
      : kind.startsWith("performance-") ? [{ id: "create", kind: "navigate" as const, label: "新增企业确认", to: destination("reporting-governance", { enterpriseId, kind, recordId: "new" }),
        permissions: permit(kind === "performance-policies" ? "reporting:performance-configure" : "reporting:performance-confirm") }] : [])]}>
    <CoreList<Row> query={query} queryKey={key} rowKey="id" pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }} columns={[
      { title: "原记录", key: "title", render: (_, row) => <DataTableText primary={"title" in row ? row.title : "question" in row ? row.question : "weights" in row ? `权重生效 ${at(row.effectiveAt)}`
        : "subjectId" in row ? `${row.subjectId} · ${row.action === "reward" ? "奖励记录" : "改进记录"}` : `${row.from} 至 ${row.until}`} secondary={row.id} /> },
      { title: "状态", key: "state", render: (_, row) => "question" in row ? supervisionStateLabels[row.state] : "state" in row ? row.state === "confirmed" ? "已确认，原版保留" : "待确认草稿" : "原版本已保留" },
      { title: "创建时间", dataIndex: "createdAt", render: at }, { title: "操作", key: "open", render: (_, row) => <Button onClick={() => navigate(kind === "periods" ? "reporting-period" : kind === "reports" ? "reporting-report" : "reporting-governance", { enterpriseId, kind, recordId: row.id })}>查看办理</Button> }
    ]} />
  </CorePage>;
}
function ReportDetail() {
  const { params } = useReportingNavigation(); return <ReportRecord key={`${params.enterpriseId}:${params.recordId}`} />;
}
function ReportRecord() {
  const { params, navigate } = useReportingNavigation(), { enterpriseId, recordId } = params, { request, queryKey } = useCoreRequest();
  const lifetime = useRef(new AbortController()); useEffect(() => () => lifetime.current.abort(), []);
  const query = useQuery({ queryKey: [...queryKey, "report-snapshot", enterpriseId, recordId], queryFn: async ({ signal }) => ReportSnapshotSchema.parse(await request(reportPath(enterpriseId, `reports/${recordId}`), { signal })) });
  return <RecordDetailLayout title="原周期报告" onBack={() => navigate("reporting-records", { enterpriseId, kind: "reports" })} header={<CorePage actions={[
    { id: "export", kind: "command", label: "导出原报告", intent: "review", disabled: !query.data || query.isFetching || Boolean(query.error), execute: async () => {
      const value = ReportExportSchema.parse(await request(reportPath(enterpriseId, `reports/${recordId}/export`), { signal: lifetime.current.signal }));
      lifetime.current.signal.throwIfAborted(); const url = URL.createObjectURL(new Blob([value.content], { type: value.mediaType }));
      try { const link = document.createElement("a"); link.href = url; link.download = `multimodal-report-${query.data!.id}.json`; link.click(); } finally { URL.revokeObjectURL(url); }
    } }
  ]}>{null}</CorePage>}><QueryState loading={query.isPending} error={query.error} onRetry={() => query.refetch({ throwOnError: true })}>
    {query.data && !query.error && <ReportingOutput value={query.data.output} />}</QueryState></RecordDetailLayout>;
}
export function reportingPages(context?: ReportingAdminContext): CoreAdminContribution<ComponentType>["pages"] {
  return [
    ...reportingOperationsPages(), ...operationsCasePages(),
    { id: "reporting", path: "/reporting", title: "统计与监管", parent: "directory", menu: { order: 7 }, permissions: permit("reporting:read"), component: Home },
    { id: "reporting-workspace", path: "/enterprises/:enterpriseId/reporting", title: "统计工作台", parent: "reporting", permissions: permit("reporting:read"), component: () => <ReportingWorkspace context={context} /> },
    { id: "reporting-records", path: "/enterprises/:enterpriseId/reporting/records/:kind", title: "报表记录", parent: "reporting-workspace", permissions: permit("reporting:read"), component: Records },
    { id: "reporting-period", path: "/enterprises/:enterpriseId/reporting/periods/:recordId", title: "期间财务资料", parent: "reporting-workspace", permissions: permit("reporting:read"), component: () => <PeriodPage context={context} /> },
    { id: "reporting-report", path: "/enterprises/:enterpriseId/reporting/reports/:recordId", title: "原周期报告", parent: "reporting-workspace", permissions: permit("reporting:read"), component: ReportDetail },
    { id: "reporting-reference", path: "/enterprises/:enterpriseId/reporting/references/:kind/:recordId/:version", title: "原组成记录", parent: "reporting-workspace", permissions: permit("reporting:read"), component: () => <ReportingReferencePage context={context} /> },
    { id: "reporting-governance", path: "/enterprises/:enterpriseId/reporting/governance/:kind/:recordId", title: "监管与绩效办理", parent: "reporting-workspace", permissions: permit("reporting:read"), component: () => <ReportingGovernancePage context={context} /> }
  ];
}
