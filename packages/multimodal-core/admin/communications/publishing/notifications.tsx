/** 普通发布、审核、确认和撤回沿公共Form/详情/确认组件；关闭AI后同样可办理。 */
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import dayjs, { type Dayjs } from "dayjs";
import { Alert, CoreList, CorePage, Form, Input, QueryState, Select, UnsavedChangesGuard, useCoreRequest, type CoreAdminPageAction } from "@rental-os/platform-admin/core";
import { ActionButton, Button, DataTableStatus, DataTableText, DatePicker, FormSection, ListSection, Pagination, RecordDetailLayout, RecordFacts, Table } from "@rental-os/platform-admin/ui";
import { EnterprisePage } from "../../../src/contracts";
import { NotificationDraft, NotificationPage, NoticeCategoryCatalog, NoticeRecipientQuery, PreviewView, PublishingCatalog, notificationControlOf, parseNotificationControl, parseNotificationPreviewView, parseNoticeRecipientPage, parseNotificationQuery } from "../../../src/communications/publishing/contracts";
import { at, destination, exclusionReasons, options, permit, PublishingFeedback, publishingStates, usePublishingDraftForm, usePublishingNavigation, usePublishingOperation } from "./shared";
import { NotificationPublicationOriginalReceipt } from "./receipt";
import { NotificationVersionHistory } from "./history";
import { NotificationControlFacts } from "./controls";
const notificationListSnapshot = (value: NotificationDraft) => value.state === "draft" || value.state === "deleted"
  ? value.prepared : value.state === "reviewed" ? value.review : value.publication?.review;
export function NotificationListPage() {
  const { request, queryKey } = useCoreRequest(), { navigate } = usePublishingNavigation();
  const [offset, setOffset] = useState(0), [limit, setLimit] = useState(20), [search, setSearch] = useState(""), [state, setState] = useState<string>();
  const [from, setFrom] = useState<Dayjs>(), [until, setUntil] = useState<Dayjs>();
  const key = [...queryKey, "notification-pages", offset, limit, search, state, from?.toISOString(), until?.toISOString()];
  const query = useQuery({ queryKey: key, queryFn: async ({ signal }) => {
    const params = parseNotificationQuery({ offset, limit, search, state, from: from?.toISOString(), until: until?.toISOString() });
    return NotificationPage.parse(await request("/notification-pages", { params, signal }));
  } });
  return <CorePage actions={[{ id: "create", label: "新建通知", kind: "navigate", emphasis: "primary", permissions: permit("notifications:manage"), to: destination("notification-create") },
    { id: "controls", label: "通知原状态", kind: "navigate", to: destination("notification-controls") }]}>
    <CoreList<NotificationDraft> query={query} queryKey={key} rowKey="id" pagination={{ offset, limit, onChange: (page, size) => { setOffset(page); setLimit(size); } }}
      controls={<><Input placeholder="通知编号或标题" maxLength={160} value={search} allowClear onChange={e => { setSearch(e.target.value); setOffset(0); }} />
        <Select placeholder="全部状态" value={state} options={options(publishingStates)} allowClear onChange={value => { setState(value); setOffset(0); }} />
        <DatePicker showTime value={from} placeholder="更新起点" onChange={value => { setFrom(value ?? undefined); setOffset(0); }} />
        <DatePicker showTime value={until} placeholder="更新终点" onChange={value => { setUntil(value ?? undefined); setOffset(0); }} /></>}
      columns={[{ title: "通知", key: "notification", render: (_, row) => <DataTableText primary={notificationListSnapshot(row)?.preview.title ?? row.selection.content?.title ?? row.selection.intent} secondary={`${row.id} · 版本 ${row.revision}`} /> },
        { title: "摘要", key: "summary", render: (_, row) => {
          const body = notificationListSnapshot(row)?.source.text ?? row.selection.content?.text;
          if (body === undefined) return "原正文待核";
          const characters = [...body];
          return characters.length > 120 ? `${characters.slice(0, 120).join("")}…` : body;
        } },
        { title: "状态", dataIndex: "state", render: value => <DataTableStatus tone={value === "published" ? "success" : "neutral"}>{publishingStates[value as NotificationDraft["state"]]}</DataTableStatus> },
        { title: "受众", key: "audience", render: (_, row) => {
          const preview = notificationListSnapshot(row);
          const stage = row.state === "deleted" ? "原草稿预览" : row.state === "draft" ? "草稿预览" : row.state === "reviewed" ? "审核预览" : "发布版受众";
          return <DataTableText primary={row.enterpriseId === null ? "公共范围" : "企业范围"} secondary={preview ? `${stage}：${preview.recipients.length} 人` : "原受众待核"} />;
        } },
        { title: "发布时间", key: "published", render: (_, row) => <DataTableText primary={row.publication ? at(row.publication.publishedAt) : "尚未发布"} secondary={`更新：${at(row.updatedAt)}`} /> },
        { title: "渠道", dataIndex: ["selection", "channel"], render: value => value === "in_app" ? "站内" : "外部渠道未接入" },
        { title: "操作", key: "action", render: (_, row) => <Button onClick={() => navigate("notification-detail", { recordId: row.id })}>查看通知</Button> }]} />
  </CorePage>;
}
type Values = { enterpriseId: string; sourceKey: string; recipientIds: string[]; channel: string; intent: string; title?: string; text?: string;
  importance?: string; validFrom?: Dayjs; validUntil?: Dayjs | null; correction?: string; categoryId?: string };
const sourceKey = (value: { kind: string; id: string; revision: number }) => `${value.kind}:${value.id}:${value.revision}`;
export function NotificationEditorPage() {
  const { params, can } = usePublishingNavigation(), id = params.recordId;
  const canReadEnterprises = can("enterprise:read"), canPublishPublic = can("notifications:public");
  const { request, queryKey } = useCoreRequest(), [form] = Form.useForm<Values>(), operation = usePublishingOperation(id);
  const opened = useRef<NotificationDraft | undefined>(undefined);
  const [recipientOffset, setRecipientOffset] = useState(0);
  const enterpriseId = Form.useWatch("enterpriseId", form), source = Form.useWatch("sourceKey", form), categoryId = Form.useWatch("categoryId", form);
  const specificNotice = source === "manual" && Boolean(categoryId);
  const query = useQuery({ queryKey: [...queryKey, "notification", id], enabled: Boolean(id), queryFn: async ({ signal }) => {
    const value = NotificationDraft.parse(await request(`/notifications/${id}`, { signal }));
    if (value.id !== id) throw new Error("通知与当前编辑对象不一致");
    return value;
  } });
  const enterprises = useQuery({ queryKey: [...queryKey, "publishing-enterprises"], enabled: canReadEnterprises,
    queryFn: async ({ signal }) => EnterprisePage.parse(await request("/enterprise-pages", { params: { offset: 0, limit: 100 }, signal })) });
  const catalog = useQuery({ queryKey: [...queryKey, "notification-catalog", enterpriseId], enabled: Boolean(enterpriseId),
    queryFn: async ({ signal }) => PublishingCatalog.parse(await request("/notification-catalog", { params: enterpriseId === "public" ? {} : { enterpriseId }, signal })) });
  const noticeCategories = useQuery({ queryKey: [...queryKey, "notification-categories", enterpriseId], enabled: source === "manual" && Boolean(enterpriseId),
    queryFn: async ({ signal }) => {
      const value = NoticeCategoryCatalog.parse(await request("/notification-categories", { params: enterpriseId === "public" ? {} : { enterpriseId }, signal }));
      if (value.enterpriseId !== (enterpriseId === "public" ? null : enterpriseId)) throw new Error("公告分类与当前发布主体不一致");
      return value;
    } });
  const noticeRecipients = useQuery({ queryKey: [...queryKey, "notification-recipients", enterpriseId, categoryId, recipientOffset], enabled: specificNotice && Boolean(enterpriseId),
    queryFn: async ({ signal }) => {
      const input = NoticeRecipientQuery.parse({ ...(enterpriseId === "public" ? {} : { enterpriseId }), categoryId, offset: recipientOffset, limit: 50 });
      return parseNoticeRecipientPage(await request("/notification-recipients", { params: input, signal }), input);
    } });
  useEffect(() => {
    const page = noticeRecipients.data;
    if (specificNotice && page && !noticeRecipients.error && page.categoryId === categoryId && page.enterpriseId === (enterpriseId === "public" ? null : enterpriseId)
      && page.offset === recipientOffset && recipientOffset > 0 && page.total <= recipientOffset) setRecipientOffset(0);
  }, [noticeRecipients.data, noticeRecipients.error, categoryId, enterpriseId, specificNotice, recipientOffset]);
  useEffect(() => {
    const value = query.data; if (!value || editor.dirty || operation.busy || operation.unknown) return; opened.current = value;
    form.setFieldsValue({ enterpriseId: value.enterpriseId ?? "public", sourceKey: value.selection.source ? sourceKey(value.selection.source) : "manual",
      recipientIds: value.selection.recipientIds, channel: value.selection.channel, intent: value.selection.intent, correction: undefined, categoryId: value.selection.content?.categoryId,
      ...(value.selection.content ? { ...value.selection.content, validFrom: dayjs(value.selection.content.validFrom), validUntil: value.selection.content.validUntil ? dayjs(value.selection.content.validUntil) : null } : {}) });
  }, [query.data, form]);
  const disabled = operation.busy || operation.unknown || !operation.ready || Boolean(operation.receipt) || catalog.isFetching || !catalog.data || Boolean(catalog.error)
    || Boolean(id && (!query.data || query.isFetching || query.error));
  const noticeUnavailable = specificNotice && (noticeCategories.isFetching || !noticeCategories.data || Boolean(noticeCategories.error)
    || noticeRecipients.isFetching || !noticeRecipients.data || Boolean(noticeRecipients.error));
  const saveDisabled = disabled || noticeUnavailable;
  const enterpriseChoicesReady = canReadEnterprises && Boolean(enterprises.data) && !enterprises.isFetching && !enterprises.error;
  const subjectDisabled = Boolean(id) || operation.busy || operation.unknown || !operation.ready || Boolean(operation.receipt)
    || (!canPublishPublic && !enterpriseChoicesReady);
  const recipientChoices = specificNotice ? noticeRecipients.error || noticeRecipients.isFetching ? [] : noticeRecipients.data?.rows ?? [] : catalog.data?.recipients ?? [];
  const editor = usePublishingDraftForm({ form, operation, permissions: permit("notifications:manage"), disabled: saveDisabled,
    receiptBasis: values => ({ action: "notification.saved", id, enterpriseId: values.enterpriseId === "public" ? null : values.enterpriseId,
      revision: (opened.current?.revision ?? 0) + 1 }),
    onSave: async values => {
      const selected = catalog.data?.sources.find(item => sourceKey(item.source) === values.sourceKey);
      if (values.sourceKey !== "manual" && !selected) throw new Error("请选择当前可读原对象");
      const kind = selected?.source.kind;
      const templateId = values.sourceKey === "manual" ? "multimodal.notice" : kind === "content" ? "multimodal.news" : kind === "report" ? "multimodal.report-ready" : "multimodal.business-update";
      if (!catalog.data?.templates.some(template => template.id === templateId)) throw new Error("该来源模板当前不可用");
      if (values.sourceKey === "manual" && values.categoryId && (noticeUnavailable || !noticeCategories.data?.categories.some(category => category.id === values.categoryId)))
        throw new Error("请重新读取当前公告分类与接收对象");
      return operation.execute("/notification-drafts", { draftId: id, expectedRevision: opened.current?.revision ?? 0, enterpriseId: values.enterpriseId === "public" ? null : values.enterpriseId,
        source: selected?.source ?? null, recipientIds: values.recipientIds, channel: values.channel, templateId, intent: values.intent,
        content: values.sourceKey === "manual" ? { title: values.title, text: values.text, importance: values.importance, validFrom: values.validFrom?.toISOString(), validUntil: values.validUntil?.toISOString() ?? null,
          ...(values.categoryId ? { categoryId: values.categoryId } : {}) } : null,
        correction: values.correction?.trim() || null });
    } });
  const actions: CoreAdminPageAction<Values>[] = [{ id: "back", label: "返回通知", kind: "navigate", slot: "navigation", to: destination(id ? "notification-detail" : "notification-publishing", id ? { recordId: id } : {}) }];
  if (operation.unknown) actions.push({ id: "reconcile", label: "核对原提交", kind: "command", execute: operation.reconcile });
  else if (operation.receipt) actions.push({ id: "result", label: "查看通知", kind: "navigate", to: destination("notification-detail", { recordId: operation.receipt.communications.id }) });
  else actions.push({ id: "save", label: "保存草稿", kind: "save", emphasis: "primary", form, onSave: editor.submit, disabled: saveDisabled });
  return <Form form={form} layout="vertical" initialValues={{ sourceKey: "manual", channel: "in_app", importance: "normal", validFrom: dayjs() }} {...editor.formProps}>
    <CorePage actions={actions}><PublishingFeedback operation={operation} /><UnsavedChangesGuard dirty={editor.dirty} busy={editor.busy || operation.busy} />
      {id && <QueryState loading={query.isPending} error={query.error} onRetry={() => query.refetch({ throwOnError: true })}>{null}</QueryState>}
      <FormSection title="来源与范围"><Form.Item name="enterpriseId" label="发布主体" rules={[{ required: true }]}><Select disabled={subjectDisabled} loading={canReadEnterprises && enterprises.isFetching}
        options={[...(canPublishPublic ? [{ value: "public", label: "公共运营" }] : []), ...(enterpriseChoicesReady ? enterprises.data!.rows : []).map(row => ({ value: row.id, label: row.legalName }))]}
        onChange={() => { form.setFieldsValue({ sourceKey: "manual", categoryId: undefined, recipientIds: [] }); setRecipientOffset(0); }} /></Form.Item>
        {canReadEnterprises && enterprises.error && <Alert type="error" title="企业目录读取失败"
          description={!id && canPublishPublic ? "企业发布主体暂不可选，可另选公共运营。" : "请重新读取企业目录。"}
          action={<ActionButton label="重新读取企业目录" successLabel="已读取企业目录" intent="refresh" pending={enterprises.isFetching}
            disabled={operation.busy || operation.unknown} onAction={() => enterprises.refetch({ throwOnError: true })} />} />}
        <QueryState loading={Boolean(enterpriseId) && catalog.isPending} error={catalog.error} onRetry={() => catalog.refetch({ throwOnError: true })}>
          <Form.Item name="sourceKey" label="通知来源" rules={[{ required: true }]}><Select disabled={!catalog.data || catalog.isFetching}
            options={[...(catalog.data?.templates.some(row => row.id === "multimodal.notice") ? [{ value: "manual", label: "人工公告" }] : []),
              ...(catalog.data?.sources ?? []).map(row => ({ value: sourceKey(row.source), label: row.label }))]}
            onChange={() => { form.setFieldsValue({ categoryId: undefined, recipientIds: [] }); setRecipientOffset(0); }} /></Form.Item>
          <Form.Item name="recipientIds" label="有限接收对象" rules={[{ required: true, type: "array", min: 1, max: 50 }]}><Select mode="multiple" disabled={saveDisabled}
            options={recipientChoices.map(row => ({ value: row.userId, label: `${row.label} · ${row.audience === "client" ? "客户" : "后台成员"}` }))} /></Form.Item>
          {specificNotice && <QueryState loading={noticeRecipients.isPending || noticeRecipients.isFetching} error={noticeRecipients.error} onRetry={() => noticeRecipients.refetch({ throwOnError: true })}>
            {noticeRecipients.data && <Pagination current={Math.floor(recipientOffset / 50) + 1} pageSize={50} total={noticeRecipients.data.total} showSizeChanger={false}
              disabled={disabled || noticeRecipients.isFetching} onChange={page => setRecipientOffset((page - 1) * 50)} />}
          </QueryState>}
        </QueryState>
        <Form.Item name="channel" label="渠道" rules={[{ required: true }]}><Select options={options({ in_app: "站内消息", email: "邮件（未接入）", sms: "短信（未接入）", push: "App推送（未接入）" })} /></Form.Item>
        <Form.Item name="intent" label="准备说明" rules={[{ required: true, max: 2000 }]}><Input.TextArea maxLength={2000} /></Form.Item>
      </FormSection>
      {source === "manual" && <FormSection title="公告内容"><Form.Item name="categoryId" label="公告分类"><Select allowClear placeholder="通用公告（全部分类订阅者）" disabled={disabled || noticeCategories.isFetching}
        options={noticeCategories.error ? [] : (noticeCategories.data?.categories ?? []).map(category => ({ value: category.id, label: category.label }))}
        onChange={() => { form.setFieldsValue({ recipientIds: [] }); setRecipientOffset(0); }} /></Form.Item>
        <QueryState loading={noticeCategories.isPending && Boolean(enterpriseId)} error={noticeCategories.error} onRetry={() => noticeCategories.refetch({ throwOnError: true })}>{null}</QueryState>
        <Form.Item name="title" label="标题" rules={[{ required: true, max: 160 }]}><Input maxLength={160} /></Form.Item>
        <Form.Item name="text" label="正文" rules={[{ required: true, max: 5000 }]}><Input.TextArea maxLength={5000} /></Form.Item>
        <Form.Item name="importance" label="重要程度" rules={[{ required: true }]}><Select options={options({ normal: "普通", important: "重要" })} /></Form.Item>
        <Form.Item name="validFrom" label="有效开始时间" rules={[{ required: true }]}><DatePicker showTime /></Form.Item>
        <Form.Item name="validUntil" label="有效结束时间"><DatePicker showTime /></Form.Item></FormSection>}
      {query.data?.publication && <FormSection title="发布更正"><Form.Item name="correction" label="本版更正说明" rules={[{ required: true, max: 1000 }]}><Input.TextArea maxLength={1000} /></Form.Item></FormSection>}
    </CorePage>
  </Form>;
}
export function NotificationDetailPage() {
  const { params, navigate } = usePublishingNavigation(), id = params.recordId, { request, queryKey } = useCoreRequest(), operation = usePublishingOperation(id), [form] = Form.useForm<{ reason: string }>();
  const [checkingPublication, setCheckingPublication] = useState(false), [checkingHistory, setCheckingHistory] = useState(false);
  const query = useQuery({ queryKey: [...queryKey, "notification", id], queryFn: async ({ signal }) => {
    const value = NotificationDraft.parse(await request(`/notifications/${id}`, { signal }));
    if (value.id !== id) throw new Error("通知与当前详情对象不一致");
    notificationControlOf(value);
    return value;
  } });
  const control = useQuery({ queryKey: [...queryKey, "notification-control", id, query.errorUpdatedAt], enabled: Boolean(query.error), queryFn: async ({ signal }) => {
    const value = parseNotificationControl(await request(`/notification-controls/${id}`, { signal }));
    if (value.id !== id) throw new Error("通知原状态与当前对象不一致");
    return value;
  } });
  const value = query.error ? undefined : query.data, reviewable = value && ["draft", "reviewed"].includes(value.state);
  const current = value ? notificationControlOf(value) : query.error && !control.error && !control.isFetching ? control.data : undefined;
  const preview = useQuery({ queryKey: [...queryKey, "notification-preview", id, value?.revision, value?.prepared?.previewHash, value?.review?.previewHash], enabled: Boolean(reviewable), queryFn: async ({ signal }) => {
    if (!value || !reviewable) throw new Error("当前通知不处于可审核状态");
    return parseNotificationPreviewView(value, await request(`/notifications/${id}/preview`, { signal }));
  } });
  const published = !reviewable ? value?.publication?.review : undefined;
  const displayed = query.isFetching ? undefined : reviewable ? (preview.error || preview.isFetching ? undefined : preview.data) : published ? PreviewView.parse({
    lifecycle: "reviewed", preview: published.preview, previewHash: published.previewHash, recipients: published.recipients, excludedRecipients: published.excludedRecipients, topic: published.source.topic,
    category: published.source.category, importance: published.source.importance, validFrom: published.source.validFrom, validUntil: published.source.validUntil
  }) : undefined;
  const ready = !query.isFetching && Boolean(value || current) && !(query.error && control.isFetching)
    && !checkingPublication && !checkingHistory && !operation.busy && !operation.unknown && operation.ready && !operation.receipt;
  const refresh = async () => {
    const result = await (query.error ? control.refetch({ throwOnError: true }) : query.refetch({ throwOnError: true }));
    if (!result.data) throw new Error("尚未取得原通知状态");
    if (operation.ready && !operation.unknown && !operation.busy) operation.prepareNext();
    return result;
  };
  const actions: CoreAdminPageAction<unknown>[] = [{ id: "back", label: "返回通知", kind: "navigate", slot: "navigation", to: destination("notification-publishing") },
    { id: "controls", label: "通知原状态", kind: "navigate", disabled: operation.busy, to: destination("notification-controls") },
    { id: "refresh", label: "刷新", kind: "command", intent: "refresh", disabled: checkingPublication || checkingHistory || query.isFetching || Boolean(query.error && control.isFetching) || operation.busy, execute: refresh }];
  if (operation.unknown) actions.push({ id: "reconcile", label: "核对原提交", kind: "command", disabled: checkingPublication || checkingHistory || query.isFetching || Boolean(query.error && control.isFetching) || operation.busy, execute: operation.reconcile });
  if (value && value.state !== "deleted") actions.push({ id: "edit", label: value.publication ? "准备更正" : "编辑草稿", kind: "navigate", disabled: !ready, permissions: permit("notifications:manage"), to: destination("notification-edit", { recordId: id }) });
  if (reviewable && preview.data && !preview.error) {
    const p = preview.data;
    if (value.state === "draft") actions.push({ id: "review", label: "确认审核预览", kind: "command", permissions: permit("notifications:publish"), disabled: !ready || preview.isFetching,
      confirmation: "确认当前来源、版本、受众、类别及渠道？审核后仍需明确确认投递。", execute: () => operation.execute(`/notifications/${id}/review`, { expectedRevision: value.revision, previewHash: p.previewHash }) });
    else actions.push({ id: "send", label: "确认站内投递", kind: "command", emphasis: "primary", permissions: permit("notifications:publish"), disabled: !ready || preview.isFetching || p.preview.channelStatus !== "available",
      confirmation: `将当前审核版本投递给 ${p.recipients.length} 位接收人？`, execute: () => operation.execute("/notifications/send", { draftId: id, enterpriseId: value.enterpriseId, expectedRevision: value.revision, previewHash: p.previewHash }) });
  }
  if (current && current.state !== "deleted" && (current.publication?.state === "published" || !current.publication)) actions.push({ id: "withdraw", label: current.publication ? "撤回通知" : "删除草稿", kind: "command", confirmTone: "danger", permissions: permit("notifications:publish"), disabled: !ready,
    confirmation: current.publication ? "撤回后旧消息仅显示撤回状态，原投递和审核记录仍保留。" : "删除未投递草稿？原办理记录仍保留。", execute: async () => { const values = await form.validateFields(); return operation.execute(`/notifications/${id}/withdraw`, { expectedRevision: current.revision, action: current.publication ? "withdraw" : "delete_draft", reason: values.reason }); } });
  return <RecordDetailLayout title={value?.review?.preview.title ?? value?.prepared?.preview.title ?? value?.selection.content?.title ?? "通知详情"} onBack={() => navigate("notification-publishing")} header={<CorePage actions={actions}>{null}</CorePage>}>
    <PublishingFeedback operation={operation} /><QueryState loading={query.isPending} error={query.error} onRetry={() => query.refetch({ throwOnError: true })}>{value && <RecordFacts items={[
      { key: "state", label: "状态", value: publishingStates[value.state] }, { key: "revision", label: "当前版本", value: value.revision },
      { key: "published", label: "发布时间", value: at(value.publication?.publishedAt ?? null) }, { key: "correction", label: "更正说明", value: value.correction ?? "无" },
      { key: "withdrawn", label: "撤回依据", value: value.publication?.reason ?? "无" }
    ]} />}</QueryState>
    {query.error && <QueryState loading={control.isPending || control.isFetching} error={control.error} onRetry={() => control.refetch({ throwOnError: true })}>
      {current && <><Alert type="warning" title="通知正文当前不可读" description="原发布状态仅供核对；撤回或删除仍按当前发布权限办理。" />
        <NotificationControlFacts control={current} /></>}
    </QueryState>}
    {value?.publication && <NotificationPublicationOriginalReceipt notification={value} disabled={query.isFetching || checkingHistory || operation.busy || operation.unknown} onBusyChange={setCheckingPublication} />}
    {(reviewable || displayed) && <QueryState loading={Boolean(reviewable && (preview.isPending || preview.isFetching || query.isFetching))} error={reviewable ? preview.error : undefined} onRetry={() => preview.refetch({ throwOnError: true })}>{displayed && <ListSection title={reviewable ? "审核预览" : "原投递版本"}>
      <RecordFacts items={[{ key: "title", label: "标题", value: displayed.preview.title }, { key: "body", label: "正文", value: displayed.preview.text },
        { key: "template", label: "模板", value: `${displayed.preview.templateId} · ${displayed.preview.templateRevision}` },
        { key: "category", label: "类别", value: displayed.category }, { key: "importance", label: "重要程度", value: displayed.importance === "important" ? "重要" : "普通" },
        { key: "channel", label: "渠道", value: displayed.preview.channelStatus === "available" ? "站内" : "外部渠道未接入" },
        { key: "audience", label: "接收范围", value: `${displayed.recipients.length} 位接收，${displayed.excludedRecipients.length} 位排除` },
        { key: "valid", label: "有效期", value: `${at(displayed.validFrom)} 至 ${at(displayed.validUntil)}` }, { key: "hash", label: "审核摘要", value: displayed.previewHash }]} />
      <Table rowKey={row => `${row.audience}:${row.userId}`} dataSource={displayed.recipients} pagination={false} columns={[
        { title: "接收对象", dataIndex: "userId" }, { title: "身份", dataIndex: "audience", render: value => value === "client" ? "客户" : "后台成员" }]} />
      {displayed.excludedRecipients.length > 0 && <Table rowKey="userId" dataSource={displayed.excludedRecipients} pagination={false} columns={[
        { title: "排除对象", dataIndex: "userId" }, { title: "原因", key: "reason", render: (_, row) => exclusionReasons[row.reason] }]} />}
    </ListSection>}</QueryState>}
    {value && <NotificationVersionHistory key={`${value.id}:${value.revision}`} notification={value}
      disabled={query.isFetching || checkingPublication || operation.busy || operation.unknown} onBusyChange={setCheckingHistory} />}
    {current && current.state !== "deleted" && <Form form={form} layout="vertical"><Form.Item name="reason" label="撤回或删除依据" rules={[{ required: true, max: 1000 }]}><Input.TextArea maxLength={1000} /></Form.Item></Form>}
  </RecordDetailLayout>;
}
