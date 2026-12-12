/** 票据模块入口与列表贡献；原宿主提供权限、主题和文件服务，不创建独立外壳或HTTP客户端。 */
import { type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import { AppliedListSearch, EnterprisePickerList, useMultimodalListState } from "../transport-resources/shared";
import { CorePage, DataTableText, Select, useCoreRequest, type CoreAdminPageAction } from "@rental-os/platform-admin/core";
import { DataTableMoney, Tabs } from "@rental-os/platform-admin/ui";
import { Button as NativeButton } from "@rental-os/platform-admin/native-ui";
import { columnRole, MultimodalList, RowAction, RowActions, shortAt, ShortCode, StatusPill, TabularText } from "../list-ui";
import { InvoiceBookPage, InvoiceObservationPage, InvoiceRequestPage, type InvoiceBook, type InvoiceObservation, type InvoiceRequest } from "../../src/invoices/contracts";
import { InvoiceFormPage, invoiceAction } from "./form";
import { InvoiceDetailPage, InvoiceQuotaPanel } from "./detail";
import { InvoiceBasisLaunch, InvoiceBasisPage } from "./basis";
import { ExternalInvoiceImportPanel } from "./external-import";
import { invoiceRedCorrectionTaskAction } from "./red-correction-tasks";
import { destination, invoicePath, InvoiceStatus, permit, useInvoiceNavigation, type InvoiceAdminFiles } from "./shared";
export type { InvoiceAdminFiles } from "./shared";
function InvoiceHome() {
  const { navigate } = useInvoiceNavigation();
  return <CorePage><EnterprisePickerList
    actions={row => <RowActions><RowAction onClick={() => navigate("invoices-enterprise", { enterpriseId: row.id })}>查看票据</RowAction></RowActions>}
    cardActions={(row, afterClose) => <NativeButton variant="secondary" size="sm" onClick={() => afterClose(() => navigate("invoices-enterprise", { enterpriseId: row.id }))}>查看票据</NativeButton>}
  /></CorePage>;
}
function InvoiceWorkspace({ files }: { files?: InvoiceAdminFiles }) {
  const { request, queryKey } = useCoreRequest(), { params, navigate } = useInvoiceNavigation(), { enterpriseId } = params;
  const [tab, setTab] = useMultimodalListState([...queryKey, enterpriseId], "invoice-tab", "requests");
  const [filters, setFilters] = useMultimodalListState([...queryKey, enterpriseId, tab], "filters", {
    offset: 0, limit: 20, search: "", direction: undefined as string | undefined
  });
  const { offset, limit, search, direction } = filters;
  const key = [...queryKey, "invoice-workspace", enterpriseId, tab, offset, limit, search, direction];
  const query = useQuery<{ rows: Array<InvoiceRequest | InvoiceBook | InvoiceObservation>; total: number }>({ queryKey: key, meta: { liveRefresh: false }, queryFn: async ({ signal }) => {
    const result = await request(invoicePath(enterpriseId, tab), { params: { offset, limit, search, ...(tab === "books" && direction ? { direction } : {}) }, signal });
    return tab === "requests" ? InvoiceRequestPage.parse(result) : tab === "observations" ? InvoiceObservationPage.parse(result) : InvoiceBookPage.parse(result);
  } });
  const actions: CoreAdminPageAction<unknown>[] = [{ id: "back", kind: "navigate", label: "选择企业", slot: "navigation", to: destination("invoices") },
    { id: "prepare", kind: "navigate", label: "准备开票／红冲", emphasis: "primary", permissions: permit("invoices:prepare"), to: invoiceAction(enterpriseId, "request") },
    { id: "register", kind: "navigate", label: "登记真实外部票", permissions: permit("invoices:register"), to: invoiceAction(enterpriseId, "register") },
    invoiceRedCorrectionTaskAction(enterpriseId)];
  return <CorePage actions={actions} view={<Tabs activeKey={tab} items={[{ key: "requests", label: "开票与红冲申请" }, { key: "books", label: "销项及来票账簿" }, { key: "observations", label: "同号待核差异" }]} onChange={value => setTab(value)} />}>
    <MultimodalList<InvoiceRequest | InvoiceBook | InvoiceObservation> key={tab} query={query} queryKey={key} rowKey="id"
      caption={tab === "requests" ? "开票与红冲申请" : tab === "books" ? "销项及来票账簿" : "同号待核差异"}
      pagination={{ offset, limit, onChange: (next, size) => setFilters({ ...filters, offset: next, limit: size }) }}
      controls={<><AppliedListSearch key={tab} label="搜索票据记录" placeholder="原记录编号" value={search} onApply={value => setFilters({ ...filters, search: value, offset: 0 })} />
        {tab === "books" && <Select value={direction} allowClear placeholder="全部账簿方向" aria-label="票据账簿方向" options={[{ value: "outgoing", label: "本企业销项" }, { value: "incoming", label: "供应商来票" }]} onChange={value => setFilters({ ...filters, direction: value, offset: 0 })} />}</>}
      columns={[{ title: "票据记录", key: "title", ...columnRole.primary(210), render: (_, row) => <DataTableText primary={"registration" in row ? `同号差异 · ${row.registration.identityNumber}` : "header" in row ? `${row.colour === "blue" ? "开票申请" : "红冲申请"}` : row.direction === "outgoing" ? "本企业销项票" : "供应商来票"} secondary={<ShortCode value={row.id} />} /> },
        { title: tab === "requests" ? "票色" : tab === "books" ? "账簿方向" : "类型", key: "kind", ...columnRole.compact(108), render: (_, row) => "header" in row
          ? <StatusPill tone={row.colour === "blue" ? "info" : "warning"}>{row.colour === "blue" ? "蓝字开票" : "红字冲红"}</StatusPill>
          : "registration" in row ? <StatusPill tone="warning">同号差异</StatusPill>
          : <StatusPill tone={row.direction === "outgoing" ? "info" : "neutral"}>{row.direction === "outgoing" ? "本企业销项" : "供应商来票"}</StatusPill> },
        { title: tab === "requests" ? "购方" : "关联费用数", key: "basis", ...(tab === "requests" ? columnRole.text(176) : columnRole.compact(104)),
          render: (_, row) => "header" in row ? row.header.buyer.legalName : <TabularText>{"registration" in row ? row.registration.affectedChargeIds.length : row.affectedChargeIds.length} 笔</TabularText> },
        { title: tab === "requests" ? "申请价税合计" : "原票据 ID", key: "amount", ...(tab === "requests" ? columnRole.money(132) : columnRole.code(152)),
          render: (_, row) => "amounts" in row ? <DataTableMoney formatted={`CNY ${row.amounts.gross}`} /> : <ShortCode value={row.documentId} /> },
        { title: "状态", dataIndex: "state", ...columnRole.status(128), render: value => <InvoiceStatus state={value} /> },
        { title: "登记时间", dataIndex: "createdAt", ...columnRole.dateTime(148), render: value => <TabularText>{shortAt(value)}</TabularText> },
        { title: "操作", ...columnRole.actions(96), render: (_, row) => <RowActions><RowAction onClick={() => navigate("invoice-detail", { enterpriseId, kind: tab, recordId: row.id })}>查看办理</RowAction></RowActions> }]} />
    <InvoiceQuotaPanel enterpriseId={enterpriseId} />
    <InvoiceBasisLaunch enterpriseId={enterpriseId} />
    {tab === "books" && <ExternalInvoiceImportPanel enterpriseId={enterpriseId} files={files} />}
  </CorePage>;
}
export function invoicePages(files?: InvoiceAdminFiles): CoreAdminContribution<ComponentType>["pages"] {
  return [
    { id: "invoices", path: "/invoices", title: "票据管理", menu: { order: 6 }, permissions: permit("invoices:read"), component: InvoiceHome },
    { id: "invoices-enterprise", path: "/enterprises/:enterpriseId/invoices", title: "票据工作台", parent: "invoices", permissions: permit("invoices:read"), component: () => <InvoiceWorkspace files={files} /> },
    { id: "invoice-detail", path: "/enterprises/:enterpriseId/invoices/view/:kind/:recordId", title: "票据详情", parent: "invoices-enterprise", permissions: permit("invoices:read"), component: () => <InvoiceDetailPage files={files} /> },
    { id: "invoice-basis", path: "/enterprises/:enterpriseId/invoices/verified-basis/:recordId", title: "人工核实开票依据", parent: "invoices-enterprise", permissions: permit("invoices:read"), component: InvoiceBasisPage },
    { id: "invoice-form", path: "/enterprises/:enterpriseId/invoices/handle/:action/:recordId", title: "票据办理", parent: "invoices-enterprise", permissions: permit("invoices:read"), component: () => <InvoiceFormPage files={files} /> }
  ];
}
