/** 模块级询价、报价、合同和平台分派入口；宿主负责菜单装配，本模块不创建外壳或HTTP客户端。 */
import { useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import { Alert, Button, CoreList, CorePage, DataTableText, Form, ListSection, QueryState, Select, UnsavedChangesGuard, useCoreForm, useCoreRequest, type CoreAdminPageAction } from "@rental-os/platform-admin/core";
import { SearchField, Tabs } from "@rental-os/platform-admin/ui";
import { AssignInquiry, DemandShareSchema, OrderDocumentSchema, OrdersPage, type OrderDocument } from "../../src/orders/contracts";
import { OrderQuoteEditorPage } from "./editor";
import { OrderDetailPage } from "./detail";
import { OrderChoice, OrderFacts, OrderOperationFeedback, at, destination, kindLabels, noteField, permit, stateLabels, useOrderOperation, useOrdersNavigation } from "./shared";
import { EnterprisePickerList, useMultimodalListState } from "../transport-resources/shared";

const businessLists = { inquiry: "企业询价", quote: "销售报价", order: "合同订单", delivery: "服务回执" } as const;
type BusinessList = keyof typeof businessLists;
const listStates: Record<BusinessList | "demand", readonly string[]> = {
  demand: ["submitted", "assigned", "partially_accepted"], inquiry: ["invited"],
  quote: ["draft", "under_review", "approved", "accepted", "rejected", "expired", "superseded"],
  order: ["received", "customer_confirmed", "cancelled"], delivery: ["submitted", "accepted", "disputed"],
};
const listAction = { inquiry: "查看询价", quote: "查看报价", order: "查看合同", delivery: "查看回执" } as const;
const identifier = z.string().uuid();
const cargoUnits: Record<string, string> = { tonne: "吨", kg: "千克", m3: "立方米", piece: "件", container: "箱", vehicle: "车" };

function rowFacts(record: OrderDocument): [string, string] {
  switch (record.kind) {
    case "demand": {
      const { payload } = record.value;
      const lines = payload.kind === "transport" ? payload.cargo : payload.services;
      const first = lines[0];
      const range = payload.kind === "transport" ? `${payload.origin.region} → ${payload.destination.region}` : payload.contact.region;
      return [`${first?.title ?? kindLabels.demand}${lines.length > 1 ? `等 ${lines.length} 项` : ""}`,
        [range, first && `${first.quantity} ${cargoUnits[first.unit] ?? first.unit}`].filter(Boolean).join(" · ")];
    }
    case "inquiry": return [record.value.customerPartyId ? "已受理的客户询价" : "待受理的客户询价", `需求单号 ${record.value.demandId}`];
    case "quote": return [record.value.lines[0]?.title || "销售报价", `${record.value.customer.legalName} · 第 ${record.value.version} 版`];
    case "order": return [record.value.internalNumber, record.value.acceptedQuote?.customer.legalName ?? (record.value.kind === "transport" ? "运输合同" : "独立服务合同")];
    case "delivery": return [record.value.providedBy, `合同 ${record.value.orderId}`];
    case "share": return [kindLabels.share, record.value.demandId];
    case "template": return [record.value.title, "周期需求"];
  }
}

function OrdersHome() {
  const { can, navigate } = useOrdersNavigation();
  return <CorePage>{can("enterprise:read") ? <EnterprisePickerList actions={row => <Button type="text" size="small" onClick={() => navigate("orders-enterprise", { enterpriseId: row.id, kind: "inquiry" })}>查看企业业务</Button>} /> : <Alert type="info" title="缺少企业目录读取权限" />}</CorePage>;
}
function OrdersList({ pool = false }: { pool?: boolean }) {
  const { params, navigate } = useOrdersNavigation(), { request, queryKey } = useCoreRequest();
  const kind = pool ? "demand" : (Object.keys(businessLists) as BusinessList[]).find(value => value === params.kind);
  const enterpriseId = pool ? undefined : params.enterpriseId;
  const [filters, setFilters] = useMultimodalListState(queryKey, "orders-list", { offset: 0, limit: 20, state: undefined as string | undefined, reference: "" });
  const [text, setText] = useState(filters.reference), [inputError, setInputError] = useState(false);
  const { offset, limit, state, reference } = filters;
  const demandReference = kind !== "order" && kind !== "delivery";
  const referenceLabel = demandReference ? "原需求单号" : "合同编号";
  const applySearch = (value: string) => {
    const input = value.trim(), clean = demandReference ? input : input.replace(/^MM-/iu, "");
    if (clean && !identifier.safeParse(clean).success) { setInputError(true); return; }
    setInputError(false); setFilters({ ...filters, reference: clean, offset: 0 });
  };
  const key = [...queryKey, "orders-list", pool, enterpriseId, kind, filters];
  const query = useQuery({ queryKey: key, meta: { liveRefresh: false }, enabled: Boolean(kind && (pool || enterpriseId)),
    queryFn: async ({ signal }) => OrdersPage.parse(await request(pool ? "/inquiry-pool" : `/enterprises/${enterpriseId}/orders`, {
      signal, params: { kind, offset, limit, state, ...(reference ? demandReference ? { demandId: reference } : { orderId: reference } : {}) },
    })) });
  if (!kind) return <CorePage><Alert type="warning" title="没有这个订单视图" description="请从「询价与合同」重新选择物流企业和业务类型。" /></CorePage>;
  return <CorePage title={kind === "demand" ? "待受理需求" : businessLists[kind]} actions={pool ? []
    : [{ id: "back", kind: "navigate", label: "返回企业选择", slot: "navigation", to: destination("orders") }]}
    view={!pool && <Tabs activeKey={kind} onChange={next => navigate("orders-enterprise", { enterpriseId: enterpriseId!, kind: next })}
      items={Object.entries(businessLists).map(([key, label]) => ({ key, label }))} />}>
    {inputError && <Alert type="warning" title={`请填写完整的${referenceLabel}`} description="可从原业务详情复制编号。已应用的查询条件不变。" />}
    <CoreList<OrderDocument> query={query} queryKey={key} rowKey={record => record.value.id}
      pagination={{ offset, limit, onChange: (next, size) => setFilters({ ...filters, offset: next, limit: size }) }}
      controls={<><SearchField label={`按${referenceLabel}查询`} placeholder={`输入完整${referenceLabel}`} value={text}
        onValueChange={value => { setText(value); setInputError(false); if (!value) applySearch(""); }} onSearch={applySearch} />
        <Select aria-label="业务状态" allowClear placeholder="全部状态" value={state}
          options={listStates[kind].map(value => ({ value, label: stateLabels[value] ?? value }))}
          onChange={next => setFilters({ ...filters, state: next, offset: 0 })} />
        <Button onClick={() => applySearch(text)}>查询</Button></>}
      columns={[
        { title: kind === "demand" ? "货物或服务" : "业务", key: "name", render: (_, record) => { const [primary, secondary] = rowFacts(record); return <DataTableText primary={primary} secondary={secondary} />; } },
        { title: "单号", key: "number", render: (_, record) => "internalNumber" in record.value ? record.value.internalNumber : record.value.id },
        ...(kind === "quote" ? [{ title: "含税金额", key: "gross", render: (_: unknown, record: OrderDocument) => record.kind === "quote"
          ? record.value.benefitReservation?.snapshot.discounted.gross ?? record.value.calculation?.totals?.gross ?? "待核价" : "—" }] : []),
        { title: "状态", key: "state", render: (_, record) => stateLabels[record.value.state] ?? record.value.state },
        { title: "更新时间", key: "at", render: (_, record) => at(record.value.updatedAt) },
        { title: "操作", key: "actions", render: (_, record) => <Button type="text" size="small" onClick={() => pool
          ? navigate("orders-pool-detail", { recordId: record.value.id })
          : navigate("orders-detail", { enterpriseId: enterpriseId!, kind: record.kind, recordId: record.value.id })}>
          {kind === "demand" ? record.value.state === "submitted" ? "查看并分派" : "查看需求" : listAction[kind]}</Button> }
      ]} />
  </CorePage>;
}
function PoolDetailPage() {
  const { params } = useOrdersNavigation(), { recordId } = params, { request, queryKey } = useCoreRequest(), [form] = Form.useForm<Record<string, unknown>>();
  const [selected, setSelected] = useState<string>(), operation = useOrderOperation(undefined, null);
  const query = useQuery({ queryKey: [...queryKey, "pool-demand", recordId], queryFn: async ({ signal }) => OrderDocumentSchema.parse(await request(`/inquiry-pool/${recordId}`, { signal })) });
  const shares = useQuery({ queryKey: [...queryKey, "pool-shares", recordId], queryFn: async ({ signal }) => z.array(DemandShareSchema).parse(await request(`/inquiry-pool/${recordId}/shares`, { signal })) });
  const unavailable = !query.data || !shares.data || Boolean(query.error || shares.error) || query.isFetching || shares.isFetching || operation.unknown || operation.busy || !operation.ready || Boolean(operation.receipt);
  const editor = useCoreForm({ form, permissions: permit("inquiries:assign"), disabled: unavailable, onSave: async values => {
    const share = shares.data?.find(value => value.id === selected && value.state === "open"); if (!share || unavailable) throw new Error("请选择当前待成交份额");
    return operation.execute(`/inquiry-shares/${share.id}/assign`, AssignInquiry.parse({ ...values, operationId: crypto.randomUUID(), expectedRevision: share.revision }));
  } });
  const openShares = shares.data?.filter(value => value.state === "open") ?? [];
  const actions: CoreAdminPageAction<Record<string, unknown>>[] = [{ id: "back", kind: "navigate", label: "返回待受理需求", slot: "navigation", to: destination("orders-pool") }];
  if (operation.unknown) actions.push({ id: "reconcile", kind: "command", label: "核对原分派", execute: async () => { const result = await operation.reconcile(); editor.markClean(); return result; } });
  else if (operation.receipt) actions.push({ id: "reload", kind: "command", label: "读取当前份额", execute: async () => { await shares.refetch({ throwOnError: true }); operation.prepareNext(); editor.markClean(); } });
  else if (openShares.length) actions.push({ id: "assign", kind: "command", label: "分派询价", emphasis: "primary", disabled: unavailable || !selected, pending: editor.busy, permissions: permit("inquiries:assign"),
    confirmation: "确认向所选企业登记本需求份额的询价？该动作不代客户成交或拆分。", execute: async () => { const result = await editor.submit(await form.validateFields()); editor.markClean(); return result; } });
  return <Form form={form} layout="vertical" {...editor.formProps}><UnsavedChangesGuard dirty={editor.dirty || operation.unknown} busy={editor.busy || operation.busy} />
    <CorePage title="分派客户询价" actions={actions}><OrderOperationFeedback operation={operation} error={editor.error} />
      <QueryState loading={query.isPending || shares.isPending} error={query.error || shares.error} onRetry={async () => { await query.refetch({ throwOnError: true }); await shares.refetch({ throwOnError: true }); }}>{query.data && <OrderFacts document={query.data} />}</QueryState>
      {!shares.isPending && !shares.error && !openShares.length && <Alert type="info" title="当前没有可分派的需求份额" />}
      {openShares.length > 0 && <ListSection title="分派询价"><Select aria-label="需求份额" placeholder="选择需求份额" value={selected} disabled={unavailable} onChange={setSelected} options={openShares.map(value => ({ value: value.id, label: value.allocations.map(line => `${line.quantity} ${line.unit}`).join("、") }))} />
        <Form.Item name="enterpriseIds" label="候选询价企业" rules={[{ required: true }]}><OrderChoice kind="enterprise" multiple disabled={unavailable} /></Form.Item>{noteField(["evidence"], "询价对象确认依据", unavailable)}
      </ListSection>}
    </CorePage>
  </Form>;
}
export function ordersPages(): CoreAdminContribution<ComponentType>["pages"] {
  return [
    { id: "orders", path: "/orders", title: "询价与合同", menu: { order: 4 }, permissions: permit("orders:read"), component: OrdersHome },
    { id: "orders-enterprise", path: "/orders/enterprises/:enterpriseId/:kind", title: "企业询价与合同", parent: "orders", permissions: permit("orders:read"), component: OrdersList },
    { id: "orders-detail", path: "/orders/enterprises/:enterpriseId/:kind/:recordId", title: "询价与合同办理", parent: "orders", permissions: permit("orders:read"), component: OrderDetailPage },
    { id: "orders-quote-edit", path: "/orders/quote/:enterpriseId/:inquiryId/:quoteId/:mode", title: "编辑报价", parent: "orders", permissions: [...permit("orders:read"), ...permit("orders:manage")], component: OrderQuoteEditorPage },
    { id: "orders-pool", path: "/inquiry-pool", title: "待受理需求", menu: { order: 5 }, permissions: permit("inquiries:assign"), component: () => <OrdersList pool /> },
    { id: "orders-pool-detail", path: "/inquiry-pool/:recordId", title: "分派询价", parent: "orders-pool", permissions: permit("inquiries:assign"), component: PoolDetailPage }
  ];
}
