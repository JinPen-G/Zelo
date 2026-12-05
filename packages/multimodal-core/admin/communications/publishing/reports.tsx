/** 本人周期订阅沿原消息和MM13报告；确认后才由原作业参加者启用。 */
import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { CorePage, Form, Input, QueryState, Select, UnsavedChangesGuard, useCoreForm, useCoreRequest, type CoreAdminPageAction } from "@rental-os/platform-admin/core";
import { Button, DataTableText, FormSection, ListSection, RecordDetailLayout, RecordFacts, Table } from "@rental-os/platform-admin/ui";
import { ReportSubscription, ReportSubscriptionCatalog, ReportSubscriptionPage, ReportSubscriptionPreview } from "../../../src/communications/publishing/contracts";
import { at, destination, options, periods, permit, PublishingFeedback, reportKinds, usePublishingNavigation, usePublishingOperation } from "./shared";
const states = { draft: "待确认", active: "已启用", paused: "已暂停" };
export function ReportSubscriptionsPage() {
  const { request, queryKey } = useCoreRequest(), { navigate } = usePublishingNavigation(), key = [...queryKey, "report-subscriptions"];
  const query = useQuery({ queryKey: key, queryFn: async ({ signal }) => ReportSubscriptionPage.parse(await request("/report-subscriptions", { signal })) });
  return <CorePage actions={[{ id: "create", label: "订阅周期报告", kind: "navigate", permissions: permit("messages:manage"), emphasis: "primary", to: destination("report-subscription-create") }]}>
    <QueryState loading={query.isPending} error={query.error} onRetry={() => query.refetch({ throwOnError: true })}><ListSection title="本人订阅"><Table<ReportSubscription> dataSource={query.data?.rows} loading={query.isFetching} rowKey="id" pagination={{ pageSize: 20 }} columns={[
      { title: "报告", key: "report", render: (_, row) => <DataTableText primary={reportKinds[row.criteria.kind]} secondary={`${periods[row.criteria.period]} · 上一完整期间 · Asia/Shanghai`} /> },
      { title: "状态", dataIndex: "state", render: value => states[value as ReportSubscription["state"]] },
      { title: "最近更新", dataIndex: "updatedAt", render: at }, { title: "操作", key: "action", render: (_, row) => <Button onClick={() => navigate("report-subscription-detail", { recordId: row.id })}>查看订阅</Button> }
    ]} /></ListSection></QueryState>
  </CorePage>;
}
type Values = { enterpriseId: string; kind: string; period: string; region?: string };
export function ReportSubscriptionEditorPage() {
  const { params } = usePublishingNavigation(), id = params.recordId, { request, queryKey } = useCoreRequest(), operation = usePublishingOperation(id), [form] = Form.useForm<Values>();
  const opened = useRef<ReportSubscription | undefined>(undefined);
  const enterpriseId = Form.useWatch("enterpriseId", form);
  const query = useQuery({ queryKey: [...queryKey, "report-subscription", id], enabled: Boolean(id), queryFn: async ({ signal }) => ReportSubscriptionPreview.parse(await request(`/report-subscriptions/${id}`, { signal })) });
  const enterprises = useQuery({ queryKey: [...queryKey, "report-subscription-catalog"], queryFn: async ({ signal }) => ReportSubscriptionCatalog.parse(await request("/report-subscription-catalog", { signal })) });
  useEffect(() => { const value = query.data?.subscription; if (value && !editor.dirty && !operation.busy && !operation.unknown) { opened.current = value; form.setFieldsValue({ ...value.criteria, region: value.criteria.filter.region }); } }, [query.data, form]);
  const disabled = !operation.ready || operation.busy || operation.unknown || Boolean(operation.receipt) || !enterprises.data || enterprises.isFetching || Boolean(enterprises.error)
    || Boolean(id && (!query.data || query.isFetching || query.error));
  const editor = useCoreForm({ form, permissions: permit("messages:manage"), disabled, onSave: values => operation.execute("/report-subscription-drafts", {
    subscriptionId: id, expectedRevision: opened.current?.revision ?? 0, enterpriseId: values.enterpriseId, kind: values.kind, period: values.period,
    timeZone: "Asia/Shanghai", templateId: "multimodal.previous-period.v1", channel: "in_app", filter: { ...(opened.current?.criteria.filter ?? {}), ...(values.region?.trim() ? { region: values.region.trim() } : { region: undefined }) }
  }) });
  const actions: CoreAdminPageAction<Values>[] = [{ id: "back", label: "返回订阅", kind: "navigate", slot: "navigation", to: destination("report-subscriptions") }];
  if (operation.unknown) actions.push({ id: "reconcile", label: "核对原提交", kind: "command", execute: operation.reconcile });
  else if (operation.receipt) actions.push({ id: "result", label: "查看确认预览", kind: "navigate", to: destination("report-subscription-detail", { recordId: operation.receipt.communications.id }) });
  else actions.push({ id: "save", label: "保存订阅草稿", kind: "save", emphasis: "primary", form, onSave: editor.submit, disabled });
  return <Form form={form} layout="vertical" initialValues={{ kind: "overview", period: "monthly" }} {...editor.formProps}><CorePage actions={actions}>
    <PublishingFeedback operation={operation} /><UnsavedChangesGuard dirty={editor.dirty} busy={editor.busy || operation.busy} />
    <QueryState loading={enterprises.isPending || Boolean(id && query.isPending)} error={enterprises.error ?? query.error} onRetry={async () => { await enterprises.refetch({ throwOnError: true }); if (id) await query.refetch({ throwOnError: true }); }}>
      <FormSection title="本人报告范围"><Form.Item name="enterpriseId" label="获权企业" rules={[{ required: true }]}><Select disabled={Boolean(id)} options={(enterprises.data?.enterprises ?? []).map(row => ({ value: row.enterpriseId, label: row.label }))}
        onChange={() => form.setFieldsValue({ kind: undefined })} /></Form.Item>
        <Form.Item name="kind" label="报告类型" rules={[{ required: true }]}><Select options={(enterprises.data?.enterprises.find(row => row.enterpriseId === enterpriseId)?.kinds ?? []).map(kind => ({ value: kind, label: reportKinds[kind] }))} /></Form.Item>
        <Form.Item name="period" label="周期" rules={[{ required: true }]}><Select options={options(periods)} /></Form.Item>
        <Form.Item name="region" label="区域筛选" rules={[{ max: 160 }]}><Input maxLength={160} /></Form.Item>
        <RecordFacts items={[{ key: "window", label: "查询模板", value: "上一完整期间，以原计划时间作为数据截止" }, { key: "channel", label: "接收方式", value: "本人站内消息" },
          { key: "zone", label: "时区", value: "Asia/Shanghai" }]} />
      </FormSection>
    </QueryState>
  </CorePage></Form>;
}
export function ReportSubscriptionDetailPage() {
  const { params, navigate } = usePublishingNavigation(), id = params.recordId, { request, queryKey } = useCoreRequest(), operation = usePublishingOperation(id);
  const query = useQuery({ queryKey: [...queryKey, "report-subscription", id], queryFn: async ({ signal }) => ReportSubscriptionPreview.parse(await request(`/report-subscriptions/${id}`, { signal })) });
  const value = query.error ? undefined : query.data?.subscription;
  const refresh = async () => { const result = await query.refetch({ throwOnError: true }); if (!operation.unknown) operation.prepareNext(); return result; };
  const disabled = !value || query.isFetching || Boolean(query.error) || operation.busy || operation.unknown || !operation.ready || Boolean(operation.receipt);
  const actions: CoreAdminPageAction<unknown>[] = [{ id: "back", label: "返回订阅", kind: "navigate", slot: "navigation", to: destination("report-subscriptions") },
    { id: "refresh", label: "刷新", kind: "command", intent: "refresh", execute: refresh }];
  if (operation.unknown) actions.push({ id: "reconcile", label: "核对原提交", kind: "command", execute: operation.reconcile });
  if (value) actions.push({ id: "edit", label: "调整订阅", kind: "navigate", permissions: permit("messages:manage"), disabled, to: destination("report-subscription-edit", { recordId: id }) },
    { id: "change", label: value.state === "active" ? "暂停订阅" : "确认订阅", kind: "command", permissions: permit("messages:manage"), disabled,
      confirmation: value.state === "active" ? "暂停后停止新增周期任务，原报告及消息仍保留。" : "确认按当前企业、报告类型、周期与筛选生成报告并投递到本人站内消息？",
      execute: () => operation.execute(`/report-subscriptions/${id}/actions`, { expectedRevision: value.revision, previewHash: query.data!.previewHash, action: value.state === "active" ? "pause" : "confirm" }) });
  return <RecordDetailLayout title="周期报告订阅" onBack={() => navigate("report-subscriptions")} header={<CorePage actions={actions}>{null}</CorePage>}>
    <PublishingFeedback operation={operation} /><QueryState loading={query.isPending} error={query.error} onRetry={refresh}>{value && <RecordFacts items={[
      { key: "enterprise", label: "企业", value: value.criteria.enterpriseId }, { key: "kind", label: "报告", value: reportKinds[value.criteria.kind] },
      { key: "period", label: "周期", value: periods[value.criteria.period] }, { key: "query", label: "查询范围", value: "上一完整期间；数据截止固定为原计划时间" },
      { key: "filters", label: "筛选", value: JSON.stringify(value.criteria.filter) }, { key: "state", label: "状态", value: states[value.state] },
      { key: "channel", label: "渠道", value: "本人站内消息；短信、邮件和App推送未接入" }, { key: "operation", label: "原操作", value: value.operationId }
    ]} />}</QueryState>
  </RecordDetailLayout>;
}
