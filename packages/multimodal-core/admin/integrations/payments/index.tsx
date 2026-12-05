/** 企业支付普通管理页面贡献；路由菜单、权限及包资产由中心注册。 */
import { useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import { Alert, Button, CoreList, CorePage, DataTableText, useCoreRequest } from "@rental-os/platform-admin/core";
import { EnterprisePage, type Enterprise } from "@rental-os/multimodal-core/contracts";
import { Id, MerchantBindingPage, type MerchantBinding } from "../../../src/integrations/payments/contracts";
import { PaymentMerchantEditorPage } from "./editor";
import { PaymentMerchantDetailPage } from "./detail";
import { PaymentOriginalPage } from "./recovery";
import { bindingStates, destination, merchantPath, permit, providerLabels, usePaymentNavigation } from "./shared";
function PaymentHomePage() { const { queryKey } = useCoreRequest(); return <Home key={JSON.stringify(queryKey)} />; }
function Home() {
  const { request, queryKey } = useCoreRequest(), { can, navigate } = usePaymentNavigation(), [offset, setOffset] = useState(0), [limit, setLimit] = useState(20);
  const key = [...queryKey, "payment-enterprises", offset, limit], query = useQuery({ queryKey: key, enabled: can("enterprise:read"),
    queryFn: async ({ signal }) => EnterprisePage.parse(await request("/enterprise-pages", { signal, params: { offset, limit } })) });
  return <CorePage title="企业收款渠道" summary="逐企业核定法律主体、自有账户与商户。已发收款沿原号查询，银行到账在原财务入口办理。">
    {can("enterprise:read") ? <CoreList<Enterprise> query={query} queryKey={key} rowKey="id" pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }} columns={[
      { title: "企业", render: (_, row) => <DataTableText primary={row.legalName} secondary={row.creditCode} /> },
      { title: "操作", render: (_, row) => <Button disabled={query.isFetching || Boolean(query.error)} onClick={() => navigate("payment-merchants", { enterpriseId: row.id })}>收款渠道</Button> }
    ]} /> : <Alert type="info" title="当前没有企业目录读取权限" description="请沿已获权的企业入口进入。" />}
  </CorePage>;
}
function PaymentMerchantsPage() { const { params } = usePaymentNavigation(), { queryKey } = useCoreRequest(); return <Merchants key={JSON.stringify([queryKey, params])} enterpriseId={Id.parse(params.enterpriseId)} />; }
function Merchants({ enterpriseId }: { enterpriseId: string }) {
  const { request, queryKey } = useCoreRequest(), { navigate } = usePaymentNavigation(), [offset, setOffset] = useState(0), [limit, setLimit] = useState(20);
  const key = [...queryKey, "payment-merchants", enterpriseId, offset, limit], query = useQuery({ queryKey: key,
    queryFn: async ({ signal }) => MerchantBindingPage.parse(await request(merchantPath(enterpriseId), { signal, params: { offset, limit } })) });
  return <CorePage title="企业商户绑定" actions={[
    { id: "back", kind: "navigate", label: "选择企业", slot: "navigation", to: destination("payment-integrations") },
    { id: "new", kind: "navigate", label: "登记商户草稿", emphasis: "primary", permissions: permit("payment-integrations:manage"), to: destination("payment-merchant-edit", { enterpriseId, bindingId: "new" }) }
  ]} summary="绑定启用后还须检查渠道就绪。未接通时可继续使用原财务人工收款路径。">
    <CoreList<MerchantBinding> query={query} queryKey={key} rowKey="id" pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }} columns={[
      { title: "商户", render: (_, row) => <DataTableText primary={row.name} secondary={`${providerLabels[row.provider]} · ${row.merchantId}`} /> },
      { title: "状态", render: (_, row) => bindingStates[row.state] }, { title: "版本", dataIndex: "revision" },
      { title: "操作", render: (_, row) => <Button disabled={query.isFetching || Boolean(query.error)} onClick={() => navigate("payment-merchant-detail", { enterpriseId, bindingId: row.id })}>查看办理</Button> }
    ]} />
  </CorePage>;
}
export function paymentIntegrationPages(): CoreAdminContribution<ComponentType>["pages"] {
  return [
    { id: "payment-integrations", path: "/payment-integrations", title: "企业收款渠道", menu: {}, permissions: permit("payment-integrations:read"), component: PaymentHomePage },
    { id: "payment-merchants", path: "/payment-integrations/enterprises/:enterpriseId", title: "企业商户绑定", parent: "payment-integrations", permissions: permit("payment-integrations:read"), component: PaymentMerchantsPage },
    { id: "payment-merchant-detail", path: "/payment-integrations/enterprises/:enterpriseId/:bindingId", title: "商户办理", parent: "payment-integrations", permissions: permit("payment-integrations:read"), component: PaymentMerchantDetailPage },
    { id: "payment-merchant-edit", path: "/payment-integrations/enterprises/:enterpriseId/edit/:bindingId", title: "商户草稿", parent: "payment-integrations", permissions: permit("payment-integrations:manage"), component: PaymentMerchantEditorPage },
    { id: "payment-original", path: "/payment-integrations/enterprises/:enterpriseId/:bindingId/items/:itemId", title: "原号查单", parent: "payment-integrations", permissions: permit("payment-integrations:read"), component: PaymentOriginalPage }
  ];
}
