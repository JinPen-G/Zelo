/** 模块级询价、报价、合同和平台分派入口；宿主负责菜单装配，本模块不创建外壳或HTTP客户端。 */
import { useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import { Alert, Button, CoreList, CorePage, DataTableText, Form, ListSection, QueryState, Select, UnsavedChangesGuard, useCoreForm, useCoreRequest, type CoreAdminPageAction } from "@rental-os/platform-admin/core";
import { Tabs } from "@rental-os/platform-admin/ui";
import { EnterprisePage, type Enterprise } from "@rental-os/multimodal-core/contracts";
import { AssignInquiry, DemandShareSchema, OrderDocumentSchema, OrdersPage, type OrderDocument } from "../../src/orders/contracts";
import { OrderQuoteEditorPage } from "./editor";
import { OrderDetailPage } from "./detail";
import { OrderChoice, OrderFacts, OrderOperationFeedback, at, destination, kindLabels, noteField, permit, stateLabels, useOrderOperation, useOrdersNavigation } from "./shared";

function OrdersHome() {
  const { request, queryKey } = useCoreRequest(), { can, navigate } = useOrdersNavigation(), [offset, setOffset] = useState(0), [limit, setLimit] = useState(20);
  const key = [...queryKey, "order-enterprises", offset, limit], query = useQuery({ queryKey: key, enabled: can("enterprise:read"), queryFn: async ({ signal }) => EnterprisePage.parse(await request("/enterprise-pages", { signal, params: { offset, limit } })) });
  return <CorePage summary="询价受理、销售报价、合同和独立服务在本企业授权内办理。" actions={[{ id: "pool", kind: "navigate", label: "平台待受理池", to: destination("orders-pool"), permissions: permit("inquiries:assign") }]}>
    {can("enterprise:read") ? <CoreList<Enterprise> query={query} queryKey={key} rowKey="id" pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }} columns={[
      { title: "企业", key: "name", render: (_, value) => <DataTableText primary={value.legalName} secondary={value.creditCode} /> }, { title: "操作", key: "actions", render: (_, value) => <Button onClick={() => navigate("orders-enterprise", { enterpriseId: value.id, kind: "inquiry" })}>询价与合同</Button> }
    ]} /> : <Alert type="info" title="按当前授权选择业务入口" description="企业目录须具有原读取权限；平台分派入口另核显式权限。" />}
  </CorePage>;
}
function OrdersList({ pool = false }: { pool?: boolean }) {
  const { params, navigate } = useOrdersNavigation(), { request, queryKey } = useCoreRequest(), [offset, setOffset] = useState(0), [limit, setLimit] = useState(20);
  const kind = pool ? "demand" : params.kind, enterpriseId = pool ? undefined : params.enterpriseId, key = [...queryKey, "orders-list", pool, enterpriseId, kind, offset, limit];
  const query = useQuery({ queryKey: key, queryFn: async ({ signal }) => OrdersPage.parse(await request(pool ? "/inquiry-pool" : `/enterprises/${enterpriseId}/orders`, { signal, params: { kind, offset, limit } })) });
  return <CorePage title={pool ? "平台待受理池" : kindLabels[kind as keyof typeof kindLabels] ?? "企业订单"} actions={[{ id: "back", kind: "navigate", label: "询价与合同", slot: "navigation", to: destination("orders") }]}
    view={!pool && <Tabs activeKey={kind} onChange={next => navigate("orders-enterprise", { enterpriseId: enterpriseId!, kind: next })} items={["inquiry", "quote", "order", "delivery"].map(key => ({ key, label: kindLabels[key as keyof typeof kindLabels] }))} />}>
    <CoreList<OrderDocument> query={query} queryKey={key} rowKey={record => record.value.id} pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }} columns={[
      { title: "业务", key: "name", render: (_, record) => <DataTableText primary={"internalNumber" in record.value ? record.value.internalNumber : "customer" in record.value ? record.value.customer.legalName : kindLabels[record.kind]} secondary={`修订 ${record.value.revision}`} /> },
      { title: "状态", key: "state", render: (_, record) => stateLabels[record.value.state] ?? record.value.state }, { title: "更新时间", key: "at", render: (_, record) => at(record.value.updatedAt) },
      { title: "操作", key: "actions", render: (_, record) => <Button onClick={() => navigate(pool ? "orders-pool-detail" : "orders-detail", { enterpriseId: enterpriseId ?? "", kind: record.kind, recordId: record.value.id })}>查看办理</Button> }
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
  const actions: CoreAdminPageAction<Record<string, unknown>>[] = [{ id: "back", kind: "navigate", label: "待受理池", slot: "navigation", to: destination("orders-pool") }];
  if (operation.unknown) actions.push({ id: "reconcile", kind: "command", label: "核对原分派", execute: async () => { const result = await operation.reconcile(); editor.markClean(); return result; } });
  else if (operation.receipt) actions.push({ id: "reload", kind: "command", label: "读取当前份额", execute: async () => { await shares.refetch({ throwOnError: true }); operation.prepareNext(); editor.markClean(); } });
  else actions.push({ id: "assign", kind: "command", label: "登记询价对象", emphasis: "primary", disabled: unavailable || !selected, pending: editor.busy, permissions: permit("inquiries:assign"),
    confirmation: "确认向所选企业登记本需求份额的询价？该动作不代客户成交或拆分。", execute: async () => { const result = await editor.submit(await form.validateFields()); editor.markClean(); return result; } });
  return <Form form={form} layout="vertical" {...editor.formProps}><UnsavedChangesGuard dirty={editor.dirty || operation.unknown} busy={editor.busy || operation.busy} />
    <CorePage title="分派客户询价" actions={actions}><OrderOperationFeedback operation={operation} error={editor.error} />
      <QueryState loading={query.isPending || shares.isPending} error={query.error || shares.error} onRetry={async () => { await query.refetch({ throwOnError: true }); await shares.refetch({ throwOnError: true }); }}>{query.data && <OrderFacts document={query.data} />}</QueryState>
      <ListSection title="获权分派"><Select aria-label="选择客户确认的份额" value={selected} disabled={unavailable} onChange={setSelected} options={shares.data?.filter(value => value.state === "open").map(value => ({ value: value.id, label: value.allocations.map(line => `${line.quantity} ${line.unit}`).join("、") }))} />
        <Form.Item name="enterpriseIds" label="候选询价企业" rules={[{ required: true }]}><OrderChoice kind="enterprise" multiple disabled={unavailable} /></Form.Item>{noteField(["evidence"], "询价对象确认依据", unavailable)}
      </ListSection>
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
