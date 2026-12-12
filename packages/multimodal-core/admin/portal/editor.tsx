/** 各类内容共用草稿编辑；企业稿只保存自身归属，审核和发布由详情页独立办理。 */
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, CorePage, Form, Input, QueryState, Select, UnsavedChangesGuard, useCoreForm, useCoreRequest, type CoreAdminPageAction } from "@rental-os/platform-admin/core";
import { FormSection, RichTextEditor } from "@rental-os/platform-admin/ui";
import { PortalContent, PortalPage, SaveContentDraft } from "../../src/portal/contracts";
import { bool, choose, ContactFields, field, lines, MediaFields, number, timestamp } from "./fields";
import { destination, kinds, options, permit, PortalOperationState, usePortalNavigation, usePortalOperation } from "./shared";
import { PortalMediaAttachments, type AttachmentActivity } from "../attachments";
type Values = Record<string, unknown>;
const toISO = (input: unknown) => typeof input === "string" && input ? new Date(input).toISOString() : input;
export function PortalEditorPage() {
  const { params } = usePortalNavigation(), { queryKey } = useCoreRequest(); return <Editor key={JSON.stringify([queryKey, params.id])} id={params.id ?? "new"} />;
}
function Editor({ id }: { id: string }) {
  const isNew = id === "new", { request, queryKey } = useCoreRequest(), { can, params } = usePortalNavigation(), [form] = Form.useForm<Values>(), initialized = useRef(false);
  const [attachmentActivity, setAttachmentActivity] = useState<AttachmentActivity>({ dirty: false, busy: false });
  const query = useQuery({ queryKey: [...queryKey, "portal-editor", id], enabled: !isNew, meta: { liveRefresh: false }, queryFn: async ({ signal }) => PortalContent.parse(await request(`/portal/records/content/${id}`, { signal })) });
  const categories = useQuery({ queryKey: [...queryKey, "portal-categories"], queryFn: async ({ signal }) => PortalPage.parse(await request("/portal/records/category", { params: { limit: 100 }, signal })) });
  const operation = usePortalOperation(isNew ? undefined : id), previous = query.error ? undefined : query.data;
  const kind = Form.useWatch(["data", "kind"], form) as keyof typeof kinds | undefined, audience = Form.useWatch(["audience", "kind"], form), price = Form.useWatch(["data", "price", "kind"], form);
  const enterprise = kind === "enterprise" || kind === "service", permission = enterprise ? "portal-enterprise:manage" : "portal:manage";
  const disabled = !can(permission) || !isNew && (!previous || query.isFetching || previous.state === "in_review" || previous.state === "deleted") || operation.busy || operation.unknown || !operation.ready || Boolean(operation.receipt);
  const editor = useCoreForm({ form, permissions: permit(permission), disabled: disabled || attachmentActivity.busy, onSave: async (values: Values) => {
    if (disabled || attachmentActivity.busy) throw new Error("当前内容不可保存");
    const data = values.data as Record<string, unknown>, clean: Record<string, unknown> = { ...data, ...(kind === "opportunity" ? { deadline: toISO(data.deadline) } : {}) };
    const audience = values.audience as { kind: string }, price = clean.price as { kind: string } | undefined;
    if (price?.kind === "inquiry") clean.price = { kind: "inquiry" };
    const body = SaveContentDraft.parse({ ...values, audience: audience.kind === "customers" ? values.audience : { kind: audience.kind }, data: clean, publishAt: toISO(values.publishAt), expiresAt: toISO(values.expiresAt), sourceObservedAt: toISO(values.sourceObservedAt),
      operationId: crypto.randomUUID(), expectedRevision: previous?.revision ?? 0, ...(isNew ? {} : { id }) });
    return operation.execute(enterprise ? "/portal/enterprise-content/drafts" : "/portal/content/drafts", body);
  } });
  useEffect(() => {
    if (initialized.current || !isNew && !previous || operation.unknown) return;
    form.setFieldsValue(previous ? { categoryId: previous.categoryId, title: previous.title, summary: previous.summary, body: previous.body, media: previous.media, data: previous.data, audience: previous.audience,
      sourceName: previous.sourceName, sourceReference: previous.sourceReference, sourceObservedAt: previous.sourceObservedAt, licenseEvidence: previous.licenseEvidence, publishAt: previous.publishAt,
      expiresAt: previous.expiresAt, archiveReadable: previous.archiveReadable, priority: previous.priority, commentsEnabled: previous.commentsEnabled, changeReason: "" }
      : { data: { kind: "news" }, media: [], audience: { kind: "public" }, expiresAt: null, archiveReadable: true, priority: 0, commentsEnabled: true, body: "", sourceReference: "" });
    initialized.current = true; editor.markClean();
  }, [previous, operation.unknown]);
  const actions: CoreAdminPageAction<Values>[] = [{ id: "back", kind: "navigate", slot: "navigation",
    label: isNew ? "返回内容列表" : "返回内容详情",
    to: isNew ? destination("portal") : destination("portal-detail", { kind: "content", id }) }];
  if (operation.unknown) actions.push({ id: "reconcile", kind: "command", label: "核对原保存", execute: () => operation.reconcile() });
  else if (operation.receipt) actions.push({ id: "saved", kind: "navigate", label: "查看保存结果", to: destination("portal-detail", { kind: "content", id: operation.receipt.records[0].id }) });
  else actions.push({ id: "save", kind: "save", label: "保存内容草稿", emphasis: "primary", intent: "save", form, onSave: editor.submit, disabled: disabled || attachmentActivity.busy });
  return <Form form={form} layout="vertical" disabled={disabled || editor.busy || attachmentActivity.busy} {...editor.formProps}><UnsavedChangesGuard dirty={editor.dirty || operation.unknown || attachmentActivity.dirty} busy={editor.busy || operation.busy || attachmentActivity.busy} />
    <CorePage<Values> title={isNew ? "新建官网内容" : "修订官网内容"} actions={actions}>
      <PortalOperationState operation={operation} error={editor.error} /><QueryState loading={!isNew && query.isPending} error={query.error} onRetry={() => query.refetch({ throwOnError: true })}>{null}</QueryState>
      <FormSection title="内容资料" description="保存草稿后提交审核，通过后可发布。"><Form.Item name={["data", "kind"]} label="内容类型" rules={[{ required: true }]}><Select disabled={!isNew || disabled} options={options(kinds)} onChange={next => {
        form.setFieldValue("data", { kind: next, ...(next === "service" ? { price: { kind: "inquiry" }, materials: [], contact: { email: null } } : {}), ...(next === "enterprise" ? { enterpriseId: params.enterpriseId, contact: { email: null } } : {}), ...(next === "opportunity" ? { materials: [], contact: { email: null } } : {}), ...(next === "download" ? { permissions: [] } : {}) });
        form.setFieldValue("categoryId", undefined); if (next === "download" || next === "external_link") form.setFieldValue("archiveReadable", false);
      }} /></Form.Item>
        <Form.Item name="categoryId" label="新闻与内容分类" rules={[{ required: true }]}><Select options={(categories.data?.rows ?? []).filter(row => row.kind === "category" && row.active && kind && row.contentKinds.includes(kind)).map(row => ({ value: row.id, label: row.kind === "category" ? row.name : "" }))} /></Form.Item>
        <QueryState loading={categories.isPending} error={categories.error} onRetry={() => categories.refetch({ throwOnError: true })}>{null}</QueryState>
        {field(["title"], "标题", 160)}{field(["summary"], "摘要", 1000, true)}<Form.Item name="body" label="正文" rules={[{ max: 20000 }]}><RichTextEditor /></Form.Item>
        {enterprise && field(["data", "enterpriseId"], "本企业标识", 36)}
      </FormSection>
      {kind === "enterprise" && <FormSection title="企业展示">{choose(["data", "serviceModes"], "服务方式", { road: "公路", rail: "铁路", water: "水运", air: "航空", storage: "仓储", consulting: "咨询", technology: "技术" }, true)}{lines(["data", "regions"], "服务区域")}<ContactFields /></FormSection>}
      {kind === "service" && <FormSection title="服务详情">{choose(["data", "serviceType"], "服务类型", { transport: "运输", storage: "仓储", insurance: "保险", tracking: "跟踪", consulting: "咨询", customs: "报关", handling: "装卸", other: "其他" })}
        {field(["data", "regions"], "服务区域", 1000, true)}{field(["data", "cargo"], "适用货物", 1000, true)}{field(["data", "process"], "服务流程", 2000, true)}{lines(["data", "materials"], "提交材料", false)}{field(["data", "deliveryConditions"], "交付条件", 2000, true)}
        {choose(["data", "price", "kind"], "价格展示", { inquiry: "询价", published: "关联正式报价规则" })}{price === "published" && <>{field(["data", "price", "ruleId"], "报价规则标识", 36)}{number(["data", "price", "revision"], "报价规则版本")}</>}<ContactFields /></FormSection>}
      {kind === "opportunity" && <FormSection title="合作机会">{choose(["data", "cooperationType"], "合作方向", { logistics: "物流", technology: "技术", storage: "仓储", other: "其他" })}{field(["data", "region"], "地区", 1000)}{field(["data", "requirements"], "合作条件", 2000, true)}{lines(["data", "materials"], "必需材料名称")}{timestamp(["data", "deadline"], "申请截止")}{field(["data", "department"], "受理部门", 160)}<ContactFields /></FormSection>}
      {kind === "download" && <FormSection title="应用版本">{choose(["data", "operatingSystem"], "系统", { android: "Android", ios: "iOS" })}{field(["data", "releaseVersion"], "发布版本", 80)}{field(["data", "systemRequirements"], "系统要求", 1000, true)}{field(["data", "changeNotes"], "更新说明", 4000, true)}{field(["data", "instructions"], "安装说明", 4000, true)}{field(["data", "targetId"], "核准下载目标标识", 191)}
        <Form.List name={["data", "permissions"]}>{(fields, { add, remove }) => <>{fields.map(item => <FormSection key={item.key} title={`应用权限 ${item.name + 1}`}>{field([item.name, "name"], "权限名称", 160)}{field([item.name, "purpose"], "用途", 500)}<Button onClick={() => remove(item.name)}>移除权限</Button></FormSection>)}<Button onClick={() => add({ name: "", purpose: "" })}>添加应用权限</Button></>}</Form.List>
      </FormSection>}
      {kind === "external_link" && <FormSection title="友情链接">{field(["data", "provider"], "提供方", 160)}{field(["data", "targetId"], "已核准目标标识", 191)}</FormSection>}
      {isNew ? <Alert type="info" title="先保存内容草稿，再上传正文媒体" /> : <PortalMediaAttachments contentId={id} disabled={disabled || editor.busy}
        onActivityChange={setAttachmentActivity} onSelect={async (reference, life) => {
          life.assertCurrent(); if (disabled || editor.busy) throw new Error("当前内容不可编辑");
          const current = PortalContent.shape.media.parse(form.getFieldValue("media") ?? []);
          const media = PortalContent.shape.media.parse([...current.filter(value => value.fileId !== reference.fileId), reference]);
          life.assertCurrent(); form.setFieldValue("media", media); editor.formProps.onValuesChange?.({ media }, form.getFieldsValue(true));
        }} />}
      <MediaFields name={["media"]} label="正文媒体" />
      <FormSection title="发布范围与来源">{choose(["audience", "kind"], "受众", { public: "所有访客", clients: "登录客户", customers: "指定企业客户" })}
        {audience === "customers" && <>{field(["audience", "enterpriseId"], "客户所属企业", 36)}{lines(["audience", "customerIds"], "客户标识")}</>}
        {timestamp(["publishAt"], "生效时间")}{timestamp(["expiresAt"], "到期时间", true)}{bool(["archiveReadable"], "允许在历史归档阅读")}{bool(["commentsEnabled"], "开放评论")}{number(["priority"], "置顶优先级（0—100）")}
        {field(["sourceName"], "内容来源", 160)}{field(["sourceReference"], "来源登记号", 500, false, false)}{timestamp(["sourceObservedAt"], "来源时间")}{field(["licenseEvidence"], "转载或公开许可依据", 2000, true)}{field(["changeReason"], "本次修订依据", 2000, true)}
      </FormSection>
    </CorePage></Form>;
}
