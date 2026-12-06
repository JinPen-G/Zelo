/** 票据模块入口与列表贡献；原宿主提供权限、主题和文件服务，不创建独立外壳或HTTP客户端。 */
import { useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import { EnterprisePage, type Enterprise } from "@rental-os/multimodal-core/contracts";
import { Button, CoreList, CorePage, DataTableText, Input, Select, useCoreRequest, type CoreAdminPageAction } from "@rental-os/platform-admin/core";
import { DataTableMoney, Tabs } from "@rental-os/platform-admin/ui";
import { InvoiceBookPage, InvoiceObservationPage, InvoiceRequestPage, type InvoiceBook, type InvoiceObservation, type InvoiceRequest } from "../../src/invoices/contracts";
import { InvoiceFormPage, invoiceAction } from "./form";
import { InvoiceDetailPage, InvoiceQuotaPanel } from "./detail";
import { InvoiceBasisLaunch, InvoiceBasisPage } from "./basis";
import { ExternalInvoiceImportPanel } from "./external-import";
import { invoiceRedCorrectionTaskAction } from "./red-correction-tasks";
import { at, destination, invoicePath, InvoiceStatus, permit, useInvoiceNavigation, type InvoiceAdminFiles } from "./shared";
export type { InvoiceAdminFiles } from "./shared";
function InvoiceHome() {
  const { request, queryKey } = useCoreRequest(), { navigate } = useInvoiceNavigation(), [offset, setOffset] = useState(0), [limit, setLimit] = useState(20), [search, setSearch] = useState("");
  const key = [...queryKey, "invoice-enterprises", offset, limit, search];
  const query = useQuery({ queryKey: key, queryFn: async ({ signal }) => EnterprisePage.parse(await request("/enterprise-pages", { params: { offset, limit, search }, signal })) });
  return <CorePage><CoreList<Enterprise> query={query} queryKey={key} rowKey="id" pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }}
    controls={<Input value={search} allowClear placeholder="企业名称或信用代码" aria-label="搜索票据企业" onChange={event => { setSearch(event.target.value); setOffset(0); }} />}
    columns={[{ title: "企业", key: "name", render: (_, row) => <DataTableText primary={row.legalName} secondary={row.creditCode} /> },
      { title: "操作", key: "action", render: (_, row) => <Button onClick={() => navigate("invoices-enterprise", { enterpriseId: row.id })}>查看票据</Button> }]} /></CorePage>;
}
function InvoiceWorkspace({ files }: { files?: InvoiceAdminFiles }) {
  const { request, queryKey } = useCoreRequest(), { params, navigate } = useInvoiceNavigation(), { enterpriseId } = params;
  const [tab, setTab] = useState("requests"), [offset, setOffset] = useState(0), [limit, setLimit] = useState(20), [search, setSearch] = useState(""), [direction, setDirection] = useState<string>();
  const key = [...queryKey, "invoice-workspace", enterpriseId, tab, offset, limit, search, direction];
  const query = useQuery<{ rows: Array<InvoiceRequest | InvoiceBook | InvoiceObservation>; total: number }>({ queryKey: key, queryFn: async ({ signal }) => {
    const result = await request(invoicePath(enterpriseId, tab), { params: { offset, limit, search, ...(tab === "books" && direction ? { direction } : {}) }, signal });
    return tab === "requests" ? InvoiceRequestPage.parse(result) : tab === "observations" ? InvoiceObservationPage.parse(result) : InvoiceBookPage.parse(result);
  } });
  const actions: CoreAdminPageAction<unknown>[] = [{ id: "back", kind: "navigate", label: "选择企业", slot: "navigation", to: destination("invoices") },
    { id: "prepare", kind: "navigate", label: "准备开票／红冲", emphasis: "primary", permissions: permit("invoices:prepare"), to: invoiceAction(enterpriseId, "request") },
    { id: "register", kind: "navigate", label: "登记真实外部票", permissions: permit("invoices:register"), to: invoiceAction(enterpriseId, "register") },
    invoiceRedCorrectionTaskAction(enterpriseId)];
  return <CorePage actions={actions} view={<Tabs activeKey={tab} items={[{ key: "requests", label: "开票与红冲申请" }, { key: "books", label: "销项及来票账簿" }, { key: "observations", label: "同号待核差异" }]} onChange={value => { setTab(value); setOffset(0); }} />}>
    <CoreList<InvoiceRequest | InvoiceBook | InvoiceObservation> query={query} queryKey={key} rowKey="id" pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }}
      controls={<><Input value={search} allowClear placeholder="原记录编号" aria-label="搜索票据记录" onChange={event => { setSearch(event.target.value); setOffset(0); }} />
        {tab === "books" && <Select value={direction} allowClear placeholder="全部账簿方向" aria-label="票据账簿方向" options={[{ value: "outgoing", label: "本企业销项" }, { value: "incoming", label: "供应商来票" }]} onChange={value => { setDirection(value); setOffset(0); }} />}</>}
      columns={[{ title: "票据记录", key: "title", render: (_, row) => <DataTableText primary={"registration" in row ? `同号差异 · ${row.registration.identityNumber}` : "header" in row ? `${row.colour === "blue" ? "开票" : "红冲"} · ${row.header.buyer.legalName}` : row.direction === "outgoing" ? "本企业销项" : "供应商来票"} secondary={row.id} /> },
        { title: "申请价税合计", key: "amount", render: (_, row) => "amounts" in row ? <DataTableMoney formatted={`CNY ${row.amounts.gross}`} /> : "见真实票据" },
        { title: "状态", dataIndex: "state", render: value => <InvoiceStatus state={value} /> }, { title: "登记时间", dataIndex: "createdAt", render: at },
        { title: "操作", key: "action", render: (_, row) => <Button onClick={() => navigate("invoice-detail", { enterpriseId, kind: tab, recordId: row.id })}>查看办理</Button> }]} />
    <InvoiceQuotaPanel enterpriseId={enterpriseId} />
    <InvoiceBasisLaunch enterpriseId={enterpriseId} />
    {tab === "books" && <ExternalInvoiceImportPanel enterpriseId={enterpriseId} files={files} />}
  </CorePage>;
}
export function invoicePages(files?: InvoiceAdminFiles): CoreAdminContribution<ComponentType>["pages"] {
  return [
    { id: "invoices", path: "/invoices", title: "票据管理", parent: "directory", menu: { order: 6 }, permissions: permit("invoices:read"), component: InvoiceHome },
    { id: "invoices-enterprise", path: "/enterprises/:enterpriseId/invoices", title: "票据工作台", parent: "invoices", permissions: permit("invoices:read"), component: () => <InvoiceWorkspace files={files} /> },
    { id: "invoice-detail", path: "/enterprises/:enterpriseId/invoices/view/:kind/:recordId", title: "票据详情", parent: "invoices-enterprise", permissions: permit("invoices:read"), component: () => <InvoiceDetailPage files={files} /> },
    { id: "invoice-basis", path: "/enterprises/:enterpriseId/invoices/verified-basis/:recordId", title: "人工核实开票依据", parent: "invoices-enterprise", permissions: permit("invoices:read"), component: InvoiceBasisPage },
    { id: "invoice-form", path: "/enterprises/:enterpriseId/invoices/handle/:action/:recordId", title: "票据办理", parent: "invoices-enterprise", permissions: permit("invoices:read"), component: () => <InvoiceFormPage files={files} /> }
  ];
}
