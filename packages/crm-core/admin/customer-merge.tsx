/** 本人客户合并预览贡献；表单、原请求账、查询缓存和动作生命周期全部沿底座公开接点。 */
import { useEffect, useLayoutEffect, useRef, useState, type ComponentType } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { corePageKey, resolveCorePageLocation, type CoreAdminContribution, type CorePageLocation } from "@rental-os/core-contracts";
import { CorePage, UnsavedChangesGuard, useCoreForm, useCorePageHost, useCoreRequest, useLocale, type CoreAdminPageAction } from "@rental-os/platform-admin/core";
import { Alert, ActionButton, Form, FormSection, Input, ListSection, QueryState, RecordDetailLayout, RecordFacts, SaveButton,
  Select, Table } from "@rental-os/platform-admin/ui";
import { useAdminSession } from "@rental-os/platform-admin/runtime";
import { clearSettingsReference, readSettingsReference, retainSettingsReference } from "@rental-os/platform-admin/forms";
import { CRM_CORE_ID, CrmIdSchema, CrmCustomerSchema, CrmCustomerPageSchema, PrepareCrmCustomerMergeSchema,
  CrmCustomerMergePreviewSchema, CrmCustomerMergeReceiptSchema, CrmCustomerMergeReceiptLookupSchema,
  type CrmCustomerMergeBlocker, type CrmCustomerMergePreview, type CrmCustomerMergeReceipt } from "@rental-os/crm-core/contracts";

export const crmCustomerMergePermissions = [{ resource: "customer", action: "read" }, { resource: "data", action: "merge" }];
const blockerText: Record<CrmCustomerMergeBlocker, [string, string]> = {
  archived: ["先按原恢复流程处理归档客户", "Restore archived customers through their original workflow"],
  different_kind: ["企业与个人不能合并", "Organizations and people cannot be merged"],
  reference_access: ["存在当前不可读的业务引用，需获权人员处理", "Some business references require an authorized operator"],
  person_scope: ["自然人还关联其他客户关系，须核定全部关系", "The person has other customer relationships that require review"],
  contact_collision: ["两客户存在相同自然人的有效联系人关系，须明确去向", "Active relationships refer to the same person; resolve them explicitly"],
  visibility_expansion: ["共享或商机投影范围可能扩大，须先调整明确授权", "Sharing or opportunity projections may expand; adjust explicit grants first"],
  service_reference: ["跨 Core 服务引用须由原来源参与核定", "Cross-Core service references require their original source authority"],
  retained_reference: ["原转化或交接记录须保留不可变依据和映射", "Original conversions or handoffs require immutable evidence and mappings"]
};
const fields = { name: ["名称", "Name"], sourceId: ["来源", "Source"], lifecycle: ["经营阶段", "Lifecycle"], region: ["地区", "Region"],
  industry: ["行业", "Industry"], tags: ["标签", "Tags"] } as const;
const references = { contact: ["联系人关系", "Contact relationship"], "contact-point": ["联系点与偏好", "Contact points and preferences"],
  opportunity: ["商机", "Opportunity"], activity: ["手工活动", "Manual activity"], "customer-task": ["客户待办", "Customer task"],
  "opportunity-task": ["商机待办", "Opportunity task"], attachment: ["附件关联", "Attachment binding"], "lead-conversion": ["原线索转化", "Original lead conversion"],
  "lead-record": ["原线索交接记录", "Original lead record handoff"] } as const;
const states = { current: ["观察仍有效", "Observation is current"], blocked: ["存在待处理引用", "References require review"],
  stale: ["资料或引用已变化", "Data or references changed"], expired: ["预览已过期", "Preview expired"], restricted: ["当前范围不可读", "Current scope is restricted"] } as const;
type Reference = { operationId: string };
const storage = () => { try { return window.localStorage; } catch { return undefined; } };
const parseReference = (input: unknown): Reference | null => {
  if (!input || typeof input !== "object" || Object.keys(input).length !== 1 || !("operationId" in input)) return null;
  const value = CrmIdSchema.safeParse(input.operationId); return value.success ? { operationId: value.data } : null;
};
function useText() { const { locale } = useLocale(); return (zh: string, en: string) => locale === "en-US" ? en : zh; }
function useNavigation() { const host = useCorePageHost(); return (to: CorePageLocation) => {
  const page = host.pages.get(corePageKey(CRM_CORE_ID, to.pageId));
  if (!page || !host.canAccess(CRM_CORE_ID, page.definition.permissions)) throw Error("CRM merge page unavailable");
  host.navigate(resolveCorePageLocation(host.pages, to));
}; }
type Values = { targetId: string; reason: string };
function Prepare({ customerId }: { customerId: string }) {
  const text = useText(), host = useCorePageHost(), session = useAdminSession(), open = useNavigation(), { request, queryKey } = useCoreRequest(), client = useQueryClient();
  const [form] = Form.useForm<Values>(), active = useRef(false), requestController = useRef<AbortController | undefined>(undefined);
  const [search, setSearch] = useState(""), [applied, setApplied] = useState(""), [failure, setFailure] = useState(false), [denied, setDenied] = useState(false), [reconciling, setReconciling] = useState(false);
  const journalKey = JSON.stringify(["core-operation", session.tenant?.tenantId, session.user?.id, CRM_CORE_ID, "customer-merge-preview", customerId]);
  const readJournal = () => readSettingsReference(storage(), journalKey, parseReference), [journal, setJournal] = useState(readJournal);
  useLayoutEffect(() => { active.current = true; return () => { active.current = false; requestController.current?.abort(); }; }, []);
  useEffect(() => { const changed = (event: StorageEvent) => { if (event.key === journalKey || event.key === null) setJournal(readJournal()); };
    window.addEventListener("storage", changed); return () => window.removeEventListener("storage", changed); }, [journalKey]);
  const source = useQuery({ queryKey: [...queryKey, "merge-source", customerId], retry: false, gcTime: 0, refetchOnWindowFocus: false,
    meta: { liveRefresh: false }, queryFn: async ({ signal }) => CrmCustomerSchema.parse(await request(`/customers/${encodeURIComponent(customerId)}`, { signal, retryAuthentication: false })) });
  const targetOptions = (term: string) => ({ queryKey: [...queryKey, "merge-targets", customerId, term, source.data?.kind], retry: false as const, gcTime: 0,
    queryFn: async ({ signal }: { signal: AbortSignal }) => CrmCustomerPageSchema.parse(await request("/customers/query", { method: "post", signal, retryAuthentication: false,
      data: { kind: source.data?.kind, search: term || undefined, offset: 0, limit: 100 } })) });
  const targets = useQuery({ ...targetOptions(applied), enabled: Boolean(source.data && !source.error), refetchOnWindowFocus: false, meta: { liveRefresh: false } });
  const candidates = search.trim() === applied ? (targets.data?.rows ?? []).filter(row => row.id !== customerId && row.ownerId === session.user?.id && !row.archived) : [];
  const targetId = Form.useWatch("targetId", form), target = candidates.find(row => row.id === targetId);
  const own = source.data?.id === customerId && source.data.ownerId === session.user?.id && !source.data.archived;
  const blocked = denied || !own || Boolean(source.error || targets.error || source.isFetching || targets.isFetching || !target
    || journal.pending || journal.blocked || reconciling) || !session.user?.permissions?.includes("crm:data:merge");
  const finish = async (original: Reference, input: unknown) => {
    const receipt = CrmCustomerMergeReceiptSchema.parse(input);
    if (receipt.operationId !== original.operationId) throw Error("CRM merge original receipt mismatch");
    if (active.current) { clearSettingsReference(storage(), journalKey, original); setJournal(readJournal()); editor.markClean();
      await client.invalidateQueries({ queryKey, refetchType: "none" });
      open({ coreId: CRM_CORE_ID, pageId: "customer-merge-preview", params: { previewId: receipt.previewId } }); }
    return receipt;
  };
  const save = async (values: Values) => {
    if (!navigator.locks || blocked || !active.current || !host.canAccess(CRM_CORE_ID, crmCustomerMergePermissions)) throw Error("CRM merge preview unavailable");
    return navigator.locks.request(journalKey, { ifAvailable: true }, async lock => {
      if (!lock || requestController.current) throw Error("CRM merge preview busy");
      const loaded = readJournal(); if (loaded.pending || loaded.blocked) throw Error("CRM original merge preview unresolved");
      const command = PrepareCrmCustomerMergeSchema.parse({ ...values, operationId: crypto.randomUUID(), sourceId: customerId,
        sourceRevision: source.data?.revision, targetRevision: target?.revision });
      const original = { operationId: command.operationId }; retainSettingsReference(storage(), journalKey, original); const saved = readJournal(); setJournal(saved);
      if (saved.blocked || saved.pending?.operationId !== original.operationId) throw Error("CRM merge journal unavailable");
      const controller = new AbortController(); requestController.current = controller; setFailure(false);
      try { return await finish(original, await request("/customer-merge-previews", { method: "post", data: command, signal: controller.signal, retryAuthentication: false })); }
      catch (error) { if (active.current) {
        setFailure(true); const response = (error as { response?: { status?: number; data?: { code?: string } } })?.response;
        if (response?.status === 403 || response?.status === 404) { setDenied(true); client.removeQueries({ queryKey }); }
        if (response?.status === 400 && response.data?.code === "input_invalid" || response?.status === 403 && response.data?.code === "denied"
          || response?.status === 404 && response.data?.code === "not_found" || response?.status === 409 && ["revision_conflict", "state_conflict"].includes(response.data?.code ?? "")) {
          clearSettingsReference(storage(), journalKey, original); setJournal(readJournal()); }
      } throw error; }
      finally { requestController.current = undefined; }
    });
  };
  const editor = useCoreForm({ form, onSave: save, permissions: crmCustomerMergePermissions, disabled: blocked });
  const reconcile = async () => {
    if (!active.current || !host.canAccess(CRM_CORE_ID, crmCustomerMergePermissions) || !navigator.locks || reconciling) throw Error("CRM merge receipt unavailable");
    setReconciling(true); setFailure(false); const controller = new AbortController(); requestController.current = controller;
    try { return await navigator.locks.request(journalKey, { ifAvailable: true }, async lock => {
      const original = readJournal().pending; if (!lock || !original) throw Error("CRM original merge request unavailable");
      const result = CrmCustomerMergeReceiptLookupSchema.parse(await request(`/customer-merge-operations/${encodeURIComponent(original.operationId)}`, { signal: controller.signal, retryAuthentication: false }));
      if (result.status !== "recorded") throw Error("CRM original merge preview remains unknown"); return finish(original, result.receipt);
    }); } catch (error) { if (active.current) setFailure(true); throw error; }
    finally { requestController.current = undefined; if (active.current) setReconciling(false); }
  };
  const actions: CoreAdminPageAction<Values>[] = [{ id: "back", kind: "navigate", label: text("客户详情", "Customer details"),
    to: { coreId: CRM_CORE_ID, pageId: "customer-detail", params: { customerId } } }];
  return <Form form={form} layout="vertical" clearOnDestroy {...editor.formProps}>
    <UnsavedChangesGuard dirty={editor.dirty || Boolean(journal.pending)} busy={editor.busy || reconciling} />
    <CorePage<Values> actions={actions}>
      <Alert type="info" title={text("先核明两条记录属于同一主体，再保存引用预览", "Verify that both records identify the same party before preparing a preview")}
        description={text("预览不会改变客户、联系人或历史。合并提交尚未启用。", "A preview changes no customer, relationship or history. Merge submission is not enabled yet.")} />
      {journal.blocked && <Alert type="error" title={text("原请求存储不可用，准备已暂停", "Original request storage unavailable; preparation paused")} />}
      {journal.pending && <Alert type="warning" title={text("先核对原预览请求", "Reconcile the original preview request")} description={<>
        <p>{journal.pending.operationId}</p><ActionButton label={text("核对原请求", "Reconcile original request")} onAction={reconcile} disabled={editor.busy || reconciling || denied} />
      </>} />}
      {failure && <Alert type="error" title={text("预览未确认，请核对资料、权限和原请求", "Preview unconfirmed; check data, access and original request")} />}
      {!denied && <QueryState loading={source.isPending || source.isFetching || targets.isFetching} error={source.error || targets.error}
        onRetry={async () => { await source.refetch(); await targets.refetch(); }}>
        {own && !source.error && <>
          <RecordFacts items={[{ key: "source", label: text("准备并入的客户", "Customer to merge"), value: source.data?.name },
            { key: "revision", label: text("当前修订", "Current revision"), value: source.data?.revision }]} />
          <FormSection title={text("保留的主客户", "Retained customer")}>
            <Input aria-label={text("目标客户名称", "Target customer name")} placeholder={text("搜索本人负责的客户", "Search customers you own")} maxLength={160}
              value={search} disabled={editor.busy || reconciling || Boolean(journal.pending)} onChange={event => { setSearch(event.target.value); form.setFieldValue("targetId", undefined); }} />
            <ActionButton label={text("搜索", "Search")} disabled={editor.busy || reconciling || Boolean(journal.pending) || targets.isFetching}
              onAction={async () => { if (!active.current || !host.canAccess(CRM_CORE_ID, crmCustomerMergePermissions)) throw Error("CRM merge search unavailable");
                const term = search.trim(); setApplied(term); form.setFieldValue("targetId", undefined); await client.fetchQuery(targetOptions(term)); }} />
            <Form.Item name="targetId" label={text("主客户", "Retained customer")} rules={[{ required: true }]}>
              <Select disabled={editor.busy || reconciling || Boolean(journal.pending) || targets.isFetching || Boolean(targets.error)}
                options={candidates.map(row => ({ value: row.id, label: row.name }))} />
            </Form.Item>
            {targets.data && targets.data.total > 100 && <Alert type="info" title={text("结果较多，请细化客户名称后搜索", "Refine the customer name to narrow the results")} />}
            <Form.Item name="reason" label={text("同一主体的核明依据", "Evidence identifying the same party")} rules={[{ required: true, whitespace: true, max: 240 }]}>
              <Input.TextArea maxLength={240} disabled={editor.busy || reconciling || Boolean(journal.pending)} />
            </Form.Item>
            <SaveButton form={form} onSave={editor.submit} disabled={blocked} label={text("保存合并预览", "Save merge preview")} />
          </FormSection>
        </>}
        {!own && source.data && <Alert type="warning" title={text("当前客户不在本人有效经营范围", "The customer is outside your active ownership scope")} />}
      </QueryState>}
      {denied && <Alert type="error" title={text("权限或归属已变化，已隐藏旧资料", "Access or ownership changed; previous details are hidden")} />}
    </CorePage>
  </Form>;
}
function Preview({ previewId }: { previewId: string }) {
  const host = useCorePageHost(), text = useText(), { request, queryKey } = useCoreRequest(), open = useNavigation();
  const query = useQuery({ queryKey: [...queryKey, "customer-merge-preview", previewId], retry: false, gcTime: 0, refetchOnWindowFocus: false,
    meta: { liveRefresh: false }, queryFn: async ({ signal }) => CrmCustomerMergePreviewSchema.parse(await request(`/customer-merge-previews/${encodeURIComponent(previewId)}`, { signal, retryAuthentication: false })) });
  const preview = !query.error && !query.isFetching ? query.data : undefined;
  const actions: CoreAdminPageAction<unknown>[] = [{ id: "list", kind: "navigate", label: text("客户列表", "Customers"), to: { coreId: CRM_CORE_ID, pageId: "customers" } },
    { id: "reload", kind: "command", label: text("重新核对", "Recheck"), permissions: crmCustomerMergePermissions, disabled: query.isFetching,
      execute: async () => { const result = await query.refetch(); if (result.isError) throw result.error; } }];
  if (preview?.source) actions.push({ id: "prepare", kind: "navigate", label: text("重新准备", "Prepare again"), permissions: crmCustomerMergePermissions,
    to: { coreId: CRM_CORE_ID, pageId: "customer-merge", params: { customerId: preview.source.id } } });
  const render = (value: string | string[]) => Array.isArray(value) ? value.join("、") : value;
  return <CorePage actions={actions}>
    <QueryState loading={query.isPending || query.isFetching} error={query.error} onRetry={async () => { const result = await query.refetch(); if (result.isError) throw result.error; }}>
      {preview && <RecordDetailLayout title={text("客户合并预览", "Customer merge preview")} header={<></>}
        onBack={() => open({ coreId: CRM_CORE_ID, pageId: "customers" })}>
        <RecordFacts items={[{ key: "state", label: text("状态", "State"), value: text(states[preview.status][0], states[preview.status][1]) },
          { key: "created", label: text("准备时间", "Prepared at"), value: new Date(preview.createdAt).toLocaleString() },
          { key: "expires", label: text("有效期至", "Valid until"), value: new Date(preview.expiresAt).toLocaleString() }]} />
        <Alert type="info" title={text("当前仅提供预览，客户尚未合并", "This is a preview; customers have not been merged")} />
        {preview.source && preview.target && <RecordFacts items={[{ key: "source", label: text("并入记录", "Merged record"), value: preview.source.name },
          { key: "target", label: text("保留主记录", "Retained record"), value: preview.target.name },
          { key: "reason", label: text("核明依据", "Verification evidence"), value: preview.reason }]} />}
        {preview.blockers?.map(blocker => <Alert key={blocker} type="warning" title={text(...blockerText[blocker])} />)}
        {preview.conflicts && <ListSection title={text("字段冲突", "Field differences")}><Table<NonNullable<CrmCustomerMergePreview["conflicts"]>[number]>
          rowKey="field" dataSource={preview.conflicts} pagination={false} columns={[
            { key: "field", title: text("字段", "Field"), render: (_, row) => text(fields[row.field][0], fields[row.field][1]) },
            { key: "source", title: text("并入记录", "Merged record"), render: (_, row) => render(row.source) },
            { key: "target", title: text("保留记录", "Retained record"), render: (_, row) => render(row.target) }
          ]} /></ListSection>}
        {preview.references && <ListSection title={text("当前获权引用", "Currently authorized references")}><Table<NonNullable<CrmCustomerMergePreview["references"]>[number]>
          rowKey={row => JSON.stringify([row.recordType, row.customerId, row.parentId, row.id])} dataSource={preview.references} pagination={false} columns={[
            { key: "type", title: text("记录类型", "Record type"), render: (_, row) => text(references[row.recordType][0], references[row.recordType][1]) },
            { key: "customer", title: text("当前客户", "Current customer"), render: (_, row) => row.customerId === preview.source?.id ? preview.source.name : preview.target?.name },
            { key: "id", title: text("原记录编号", "Original record ID"), dataIndex: "id" }, { key: "revision", title: text("修订", "Revision"), dataIndex: "revision" }
          ]} /></ListSection>}
        {preview.status === "restricted" || preview.status === "stale" || preview.status === "expired" ? <Alert type="warning"
          title={text("旧预览正文已隐藏，请从当前获权客户重新准备", "Previous preview details are hidden; prepare from currently authorized customers")} /> : null}
      </RecordDetailLayout>}
    </QueryState>
  </CorePage>;
}
export function CrmCustomerMergePage() { const host = useCorePageHost(), id = CrmIdSchema.safeParse(host.params?.customerId), text = useText();
  return id.success ? <Prepare key={host.lifetimeKey} customerId={id.data} /> : <CorePage><Alert type="error" title={text("客户入口不可用", "Customer entry unavailable")} /></CorePage>; }
export function CrmCustomerMergePreviewPage() { const host = useCorePageHost(), id = CrmIdSchema.safeParse(host.params?.previewId), text = useText();
  return id.success ? <Preview key={host.lifetimeKey} previewId={id.data} /> : <CorePage><Alert type="error" title={text("预览入口不可用", "Preview entry unavailable")} /></CorePage>; }
export function crmCustomerMergePages(): CoreAdminContribution<ComponentType>["pages"] { return [
  { id: "customer-merge", path: "/customers/:customerId/merge", parent: "customer-detail", title: { default: "客户合并预览", translations: { "en-US": "Customer merge preview" } },
    permissions: crmCustomerMergePermissions, component: CrmCustomerMergePage },
  { id: "customer-merge-preview", path: "/customer-merge-previews/:previewId", title: { default: "合并引用核对", translations: { "en-US": "Merge reference review" } },
    permissions: crmCustomerMergePermissions, component: CrmCustomerMergePreviewPage }
]; }
