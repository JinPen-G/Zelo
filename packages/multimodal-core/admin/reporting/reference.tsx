/** 下钻重新检查原记录和文件范围，监管意见以追加方式记录，原企业金额不在此页面修改。 */
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert, CorePage, Form, Input, ListSection, QueryState, Select, Table, UnsavedChangesGuard, useCoreForm, useCoreRequest, type CoreAdminPageAction } from "@rental-os/platform-admin/core";
import { RecordDetailLayout, RecordFacts } from "@rental-os/platform-admin/ui";
import { OpenSupervisionCase, ReportReference, ReportingReferenceDetail, SaveSupervisionNote } from "../../src/reporting/contracts";
import { ReportingReceiptSchema } from "../../src/reporting/receipts";
import { columnRole, RowAction, RowActions, shortAt, ShortCode, TabularText } from "../list-ui";
import { enterpriseOperationFailure, useEnterpriseOperation } from "../operations";
import { destination, permit, reportPath, useReportingNavigation, type ReportingAdminContext } from "./shared";
export function ReportingReferencePage({ context }: { context?: ReportingAdminContext }) {
  const { params } = useReportingNavigation(); return <Reference key={`${params.enterpriseId}:${params.kind}:${params.recordId}:${params.version}`} context={context} />;
}
function Reference({ context }: { context?: ReportingAdminContext }) {
  const { params, navigate, can } = useReportingNavigation(), { enterpriseId, kind, recordId, version } = params, { request, queryKey } = useCoreRequest();
  type Values = { mode: "note" | "request"; text: string; evidence: string; previousId?: string };
  const [form] = Form.useForm<Values>(), operation = useEnterpriseOperation(enterpriseId), lifetime = useRef(new AbortController());
  const [downloadError, setDownloadError] = useState<unknown>(), [busy, setBusy] = useState(false);
  useEffect(() => () => lifetime.current.abort(), []);
  const reference = ReportReference.parse({ enterpriseId, kind, id: recordId, version });
  const query = useQuery({ queryKey: [...queryKey, "report-reference", reference], queryFn: async ({ signal }) => ReportingReferenceDetail.parse(await request(reportPath(enterpriseId, "reference"),
    { method: "post", data: reference, signal, retryAuthentication: false })) });
  const unavailable = !query.data || query.isFetching || Boolean(query.error);
  const editor = useCoreForm({ form, permissions: permit("reporting:supervision-note"), disabled: unavailable || operation.busy || operation.unknown || Boolean(operation.receipt), onSave: async values => {
    const parsed = values.mode === "request" ? OpenSupervisionCase.parse({ reference, question: values.text, evidence: values.evidence, operationId: crypto.randomUUID() })
      : SaveSupervisionNote.parse({ text: values.text, evidence: values.evidence, reference, previousId: values.previousId || null, operationId: crypto.randomUUID() });
    const { operationId: _operationId, ...body } = parsed; return operation.execute(reportPath(enterpriseId, values.mode === "request" ? "supervision-cases" : "supervision-notes"), body);
  } });
  const actions: CoreAdminPageAction<Values>[] = [{ id: "back", kind: "navigate", label: "返回统计", slot: "navigation", to: destination("reporting-workspace", { enterpriseId }) }];
  if (!operation.receipt && can("reporting:supervision-note")) actions.push({ id: "note", kind: "save", label: "提交监管事项", form, onSave: editor.submit,
    permissions: permit("reporting:supervision-note"), disabled: unavailable || operation.busy || operation.unknown || !operation.ready });
  if (operation.unknown) actions.push({ id: "original", kind: "command", label: "核对原意见提交", intent: "review", execute: () => operation.reconcile() });
  const value = query.error ? undefined : query.data, receipt = operation.receipt ? ReportingReceiptSchema.parse(operation.receipt) : undefined;
  if (receipt?.reporting.kind === "supervision_case") actions.push({ id: "case", kind: "navigate", label: "查看说明事项", to: destination("reporting-governance", { enterpriseId, kind: "supervision-cases", recordId: receipt.reporting.value.id }) });
  const locked = unavailable || editor.busy || operation.busy || operation.unknown || Boolean(receipt);
  return <Form form={form} layout="vertical" initialValues={{ mode: "note" }} {...editor.formProps}><UnsavedChangesGuard dirty={editor.dirty || operation.unknown} busy={editor.busy || operation.busy} />
    <RecordDetailLayout title="报表原组成记录" onBack={() => navigate("reporting-workspace", { enterpriseId })} header={<CorePage actions={actions}>{null}</CorePage>}>
      {receipt && <Alert type="success" title="已保存原监管事项" description={receipt.operationId} />}
      {Boolean(editor.error || operation.failure || downloadError) && <Alert type="error" title="当前操作未完成" description={enterpriseOperationFailure(editor.error || operation.failure || downloadError)} />}
      <QueryState loading={query.isPending} error={query.error} onRetry={() => query.refetch({ throwOnError: true })}>{value && <>
        <ListSection title="当前获权原明细"><RecordFacts items={value.fields.map((field, index) => ({ key: String(index), label: field.label, value: field.value ?? "原来源待核" }))} /></ListSection>
        <ListSection title="相关业务附件"><Table rowKey="attachmentId" dataSource={value.attachments} pagination={false} columns={[
          { title: "原文件", dataIndex: "fileName", ...columnRole.primary(240) },
          { title: "操作", ...columnRole.actions(124), render: (_, file) => <RowActions><RowAction disabled={!context?.download || unavailable || busy} onClick={async () => {
            setBusy(true); setDownloadError(undefined);
            try { await context!.download!(file, { enterpriseId, signal: lifetime.current.signal }); }
            catch (error) { if (!lifetime.current.signal.aborted) setDownloadError(error); }
            finally { if (!lifetime.current.signal.aborted) setBusy(false); }
          }}>读取获权原文件</RowAction></RowActions> }
        ]} /></ListSection>
        <ListSection title="监管意见及更正历史"><Table rowKey="id" dataSource={value.notes} pagination={{ pageSize: 10 }} columns={[
          { title: "意见", dataIndex: "text", ...columnRole.primary(220) },
          { title: "依据", dataIndex: "evidence", ...columnRole.text(180) },
          { title: "时间", dataIndex: "createdAt", ...columnRole.dateTime(148), render: value => <TabularText>{shortAt(value)}</TabularText> },
          { title: "原更正引用", dataIndex: "previousId", ...columnRole.code(144), render: value => <ShortCode value={value} /> }
        ]} /></ListSection>
      </>}</QueryState>
      {can("reporting:supervision-note") && <ListSection title="监管事项">
        <Form.Item name="mode" label="办理类型" rules={[{ required: true }]}><Select disabled={locked} options={[{ value: "note", label: "追加监管意见" }, { value: "request", label: "要求责任企业说明" }]} /></Form.Item>
        <Form.Item name="text" label="监管意见或待说明事项" rules={[{ required: true }, { max: 5000 }]}><Input.TextArea disabled={locked} /></Form.Item>
        <Form.Item name="evidence" label="核查依据" rules={[{ required: true }, { max: 2000 }]}><Input.TextArea disabled={locked} /></Form.Item>
        <Form.Item name="previousId" label="更正原意见引用（仅追加意见时可选）"><Input disabled={locked} /></Form.Item>
      </ListSection>}
    </RecordDetailLayout>
  </Form>;
}
