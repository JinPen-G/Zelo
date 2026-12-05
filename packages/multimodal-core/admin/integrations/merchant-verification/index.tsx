/** 贡献普通企业核验列表、草稿、人工确认与历史；由中心统一注册菜单和标准包资产。 */
import { useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import { Alert, Button, CoreList, CorePage, DataTableText, useCoreRequest } from "@rental-os/platform-admin/core";
import { EnterprisePage, type Enterprise } from "@rental-os/multimodal-core/contracts";
import { Id, MerchantVerificationPage, type MerchantVerificationRecord } from "../../../src/integrations/merchant-verification/contracts";
import { MerchantVerificationEditorPage } from "./editor";
import { MerchantVerificationDetailPage, MerchantVerificationHistoryPage } from "./detail";
import { destination, permit, useMerchantVerificationNavigation, verificationPath, verificationProviders, verificationStates } from "./shared";
function MerchantVerificationHomePage() { const { queryKey } = useCoreRequest(); return <Home key={JSON.stringify(queryKey)} />; }
function Home() {
  const { request, queryKey } = useCoreRequest(), { can, navigate } = useMerchantVerificationNavigation(), [offset, setOffset] = useState(0), [limit, setLimit] = useState(20);
  const key = [...queryKey, "merchant-verification-enterprises", offset, limit], query = useQuery({ queryKey: key, enabled: can("enterprise:read"),
    queryFn: async ({ signal }) => EnterprisePage.parse(await request("/enterprise-pages", { signal, params: { offset, limit } })) });
  return <CorePage title="企业商户核验" summary="本企业财务或管理员根据原签约资料人工核验。法律主体、收款账户和真实商户逐一对应。">
    {can("enterprise:read") ? <CoreList<Enterprise> query={query} queryKey={key} rowKey="id" pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }} columns={[
      { title: "企业", render: (_, row) => <DataTableText primary={row.legalName} secondary={row.creditCode} /> },
      { title: "操作", render: (_, row) => <Button disabled={query.isFetching || Boolean(query.error)} onClick={() => navigate("merchant-verifications", { enterpriseId: row.id })}>核验资料</Button> }
    ]} /> : <Alert type="info" title="请从已获权企业入口进入" description="当前没有企业目录读取权限。" />}
  </CorePage>;
}
function MerchantVerificationsPage() { const { params } = useMerchantVerificationNavigation(), { queryKey } = useCoreRequest(); return <Records key={JSON.stringify([queryKey, params])} enterpriseId={Id.parse(params.enterpriseId)} />; }
function Records({ enterpriseId }: { enterpriseId: string }) {
  const { request, queryKey } = useCoreRequest(), { navigate } = useMerchantVerificationNavigation(), [offset, setOffset] = useState(0), [limit, setLimit] = useState(20);
  const key = [...queryKey, "merchant-verifications", enterpriseId, offset, limit], query = useQuery({ queryKey: key,
    queryFn: async ({ signal }) => MerchantVerificationPage.parse(await request(verificationPath(enterpriseId), { signal, params: { offset, limit } })) });
  return <CorePage title="商户人工核验资料" actions={[
    { id: "back", kind: "navigate", slot: "navigation", label: "选择企业", to: destination("merchant-verification-home") },
    { id: "new", kind: "navigate", label: "登记核验草稿", emphasis: "primary", permissions: permit("payment-integrations:manage"), to: destination("merchant-verification-edit", { enterpriseId, recordId: "new" }) }
  ]} summary="草稿保存后单独核验。已核资料只可停用，换版另建并关联历史。">
    <CoreList<MerchantVerificationRecord> query={query} queryKey={key} rowKey="id" pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }} columns={[
      { title: "商户", render: (_, row) => <DataTableText primary={row.name} secondary={`${verificationProviders[row.provider]} · ${row.merchantId}`} /> },
      { title: "状态", render: (_, row) => verificationStates[row.state] }, { title: "版本", dataIndex: "revision" },
      { title: "操作", render: (_, row) => <Button disabled={query.isFetching || Boolean(query.error)} onClick={() => navigate("merchant-verification-detail", { enterpriseId, recordId: row.id })}>查看办理</Button> }
    ]} />
  </CorePage>;
}
export function merchantVerificationPages(): CoreAdminContribution<ComponentType>["pages"] {
  return [
    { id: "merchant-verification-home", path: "/merchant-verification", title: "企业商户核验", menu: {}, permissions: permit("payment-integrations:read"), component: MerchantVerificationHomePage },
    { id: "merchant-verifications", path: "/merchant-verification/enterprises/:enterpriseId", title: "核验资料", parent: "merchant-verification-home", permissions: permit("payment-integrations:read"), component: MerchantVerificationsPage },
    { id: "merchant-verification-edit", path: "/merchant-verification/enterprises/:enterpriseId/edit/:recordId", title: "核验草稿", parent: "merchant-verification-home", permissions: permit("payment-integrations:manage"), component: MerchantVerificationEditorPage },
    { id: "merchant-verification-detail", path: "/merchant-verification/enterprises/:enterpriseId/:recordId", title: "人工核验", parent: "merchant-verification-home", permissions: permit("payment-integrations:read"), component: MerchantVerificationDetailPage },
    { id: "merchant-verification-replace", path: "/merchant-verification/enterprises/:enterpriseId/:sourceId/replace", title: "核验换版", parent: "merchant-verification-home", permissions: permit("payment-integrations:manage"), component: MerchantVerificationEditorPage },
    { id: "merchant-verification-history", path: "/merchant-verification/enterprises/:enterpriseId/:recordId/versions/:revision", title: "核验历史", parent: "merchant-verification-home", permissions: permit("payment-integrations:read"), component: MerchantVerificationHistoryPage }
  ];
}
