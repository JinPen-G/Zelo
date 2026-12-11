/** 实际财务模块公共工作台；金额和状态均读取原Core，源版本、业务与资金结果分别呈现。 */
import { useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import { AppliedListSearch, EnterprisePickerList } from "../transport-resources/shared";
import { Button, CoreList, CorePage, CorePageActions, DataTableText, Input, Select, useCoreRequest, type CoreAdminPageAction } from "@rental-os/platform-admin/core";
import { DataTableMoney, RecordFacts, Tabs } from "@rental-os/platform-admin/ui";
import { ChargePage, CostAllocationPage, MovementPage, ReconciliationDraftPage, RefundPage, StatementPage, type Charge, type CostAllocation, type MoneyMovement, type ReconciliationDraft, type Refund, type Statement } from "../../src/settlements/contracts";
import { actionDestination } from "./form-definition";
import { SettlementFormPage } from "./form";
import { SettlementDetailPage, SettlementCloseoutPage } from "./detail";
import { settlementPaymentPages } from "./payments";
import { costReversalAction } from "./cost-reversals";
import { prepaidCarryoverListAction, prepaidSurplusAction } from "./prepaid-balances";
import { MovementImportPanel } from "./movement-import";
import { ChargeImportPanel } from "./charge-import";
import { at, destination, directionLabels, options, permit, settlementPath, SettlementStatus, settlementTabs, useSettlementNavigation, type SettlementTab } from "./shared";
type Row = Charge | MoneyMovement | Refund | Statement | CostAllocation | ReconciliationDraft;
function SettlementsHome() {
  const { navigate } = useSettlementNavigation();
  return <CorePage><EnterprisePickerList actions={row => <Button type="text" size="small" onClick={() => navigate("settlements-enterprise", { enterpriseId: row.id })}>查看财务结算</Button>} /></CorePage>;
}
function SettlementsWorkspace() {
  const { request, queryKey } = useCoreRequest(), { params, navigate } = useSettlementNavigation(), { enterpriseId } = params;
  const [tab, setTab] = useState<SettlementTab>("charges"), [offset, setOffset] = useState(0), [limit, setLimit] = useState(20), [search, setSearch] = useState(""),
    [direction, setDirection] = useState<string>(), [businessId, setBusinessId] = useState("");
  const key = [...queryKey, "settlements-workspace", enterpriseId, tab, offset, limit, search, direction, businessId];
  const query = useQuery<{ rows: Row[]; total: number }>({ queryKey: key, queryFn: async ({ signal }) => {
    const result = await request(settlementPath(enterpriseId, tab), { params: { offset, limit, search, ...(tab !== "costs" && direction ? { direction } : {}), ...(businessId ? { businessId } : {}) }, signal });
    return tab === "charges" ? ChargePage.parse(result) : tab === "movements" ? MovementPage.parse(result) : tab === "refunds" ? RefundPage.parse(result) : tab === "statements" ? StatementPage.parse(result)
      : tab === "reconciliations" ? ReconciliationDraftPage.parse(result) : CostAllocationPage.parse(result);
  } });
  const action = tab === "charges" ? "prepare-charge" : tab === "movements" ? "save-movement" : tab === "refunds" ? "save-refund" : tab === "statements" ? "save-statement" : tab === "reconciliations" ? "save-reconciliation" : "allocate-cost";
  const permission = ["charges", "refunds", "reconciliations"].includes(tab) ? "settlements:prepare" : tab === "movements" ? "settlements:money" : tab === "statements" ? "settlements:reconcile" : "settlements:cost";
  const actions: CoreAdminPageAction<unknown>[] = [{ id: "back", kind: "navigate", label: "选择企业", slot: "navigation", to: destination("settlements") },
    { id: "payments", kind: "navigate", label: "付款与受益分配", slot: "tools", to: destination("settlement-payments", { enterpriseId }) },
    { id: "new", kind: "navigate", label: tab === "charges" ? "准备实际费用" : tab === "movements" ? "登记收付凭证" : tab === "refunds" ? "准备退款申请" : tab === "statements" ? "编制对账单" : tab === "reconciliations" ? "保存对账建议" : "分摊自营成本", emphasis: "primary", permissions: permit(permission), to: actionDestination(enterpriseId, action) },
    { id: "closeout", kind: "navigate", label: "结单报告", slot: "tools", to: destination("settlement-closeout", { enterpriseId }) }];
  if (tab === "costs" && query.isSuccess && !query.isPlaceholderData && !query.isFetching && query.fetchStatus === "idle" && !query.error) {
    for (const row of query.data.rows) {
      const original = costReversalAction(enterpriseId, row as CostAllocation);
      if (original) actions.push({ ...original, id: `cost-reversal:${row.id}`, slot: `content:cost-reversal-${row.id}` });
    }
  }
  if (!query.error && query.data) for (const row of query.data.rows) {
    if (row.enterpriseId !== enterpriseId) continue;
    const originals = tab === "charges" && "chargeName" in row && row.direction === "receivable"
      ? [prepaidCarryoverListAction(row.enterpriseId, row.counterpartyId, row.business)]
      : tab === "movements" && "actualPayer" in row && row.kind === "receipt" && row.business
        ? [prepaidSurplusAction(row.enterpriseId, row.counterpartyId, row.business, row.id), prepaidCarryoverListAction(row.enterpriseId, row.counterpartyId, row.business)] : [];
    actions.push(...originals.map(targetAction => ({ ...targetAction, id: `${targetAction.id}:${row.id}`,
      slot: `content:prepaid-${row.id}` as const, disabled: query.isFetching })));
  }
  return <CorePage actions={actions} view={<Tabs activeKey={tab} items={options(settlementTabs).map(value => ({ key: value.value, label: value.label }))}
    onChange={value => { setTab(value as SettlementTab); setOffset(0); }} />}>
    <CoreList<Row> query={query} queryKey={key} rowKey="id" pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }}
      controls={<><AppliedListSearch label="按账务记录编号搜索" placeholder="账务记录编号" value={search} onApply={value => { setSearch(value); setOffset(0); }} />
        <Input value={businessId} allowClear aria-label="筛选原业务单号" placeholder="运输或独立服务编号" onChange={event => { setBusinessId(event.target.value); setOffset(0); }} />
        {tab !== "costs" && <Select value={direction} allowClear aria-label="应收应付方向" placeholder="全部方向" options={options(directionLabels)} onChange={value => { setDirection(value); setOffset(0); }} />}</>}
      columns={[{ title: "账务记录", key: "name", render: (_, row) => <DataTableText primary={"chargeName" in row ? `${row.chargeName} · ${directionLabels[row.direction]}`
        : "actualPayer" in row ? `${row.kind === "receipt" ? "收款" : "付款"} · ${row.actualPayer} → ${row.actualPayee}` : "reason" in row ? row.reason : "candidates" in row ? "原款项对账建议" : "direction" in row ? `${directionLabels[row.direction]}对账单` : "自营成本分摊历史"} secondary={"taxStatus" in row && row.replacesId ? `${row.id} · 替代 ${row.replacesId}` : row.id} /> },
        { title: "原金额", key: "amount", render: (_, row) => <DataTableMoney formatted={`CNY ${"amounts" in row ? row.amounts.gross : "availableAmount" in row ? row.availableAmount : row.amount}`} /> },
        { title: "状态", dataIndex: "state", render: value => <SettlementStatus state={value} /> },
        { title: "登记时间", dataIndex: "createdAt", render: value => at(value) },
        { title: "操作", key: "actions", render: (_, row) => tab === "costs" ? <><RecordFacts items={(row as CostAllocation).allocations.map(line => ({ key: line.business.id,
          label: line.business.id, value: <DataTableMoney formatted={`CNY ${line.amount}`} /> }))} /><CorePageActions slot={`content:cost-reversal-${row.id}`} /></>
          : <><Button onClick={() => navigate("settlement-detail", { enterpriseId, kind: tab, recordId: row.id })}>查看办理</Button><CorePageActions slot={`content:prepaid-${row.id}`} /></> }
      ]} />
    {tab === "movements" && <MovementImportPanel key={JSON.stringify([...queryKey, enterpriseId])} enterpriseId={enterpriseId} />}
    {tab === "charges" && <ChargeImportPanel key={JSON.stringify([...queryKey, enterpriseId])} enterpriseId={enterpriseId} />}
  </CorePage>;
}
export function settlementPages(): CoreAdminContribution<ComponentType>["pages"] {
  return [
    ...settlementPaymentPages(),
    { id: "settlements", path: "/settlements", title: "业务财务", parent: "directory", menu: { order: 5 }, permissions: permit("settlements:read"), component: SettlementsHome },
    { id: "settlements-enterprise", path: "/enterprises/:enterpriseId/settlements", title: "实际账务", parent: "settlements", permissions: permit("settlements:read"), component: SettlementsWorkspace },
    { id: "settlement-detail", path: "/enterprises/:enterpriseId/settlements/:kind/:recordId", title: "账务详情", parent: "settlements-enterprise", permissions: permit("settlements:read"), component: SettlementDetailPage },
    { id: "settlement-form", path: "/enterprises/:enterpriseId/settlements/handle/:action/:recordId", title: "财务办理", parent: "settlements-enterprise", permissions: permit("settlements:read"), component: SettlementFormPage },
    { id: "settlement-claim-receipt", path: "/enterprises/:enterpriseId/settlements/handle/:action/:recordId/claim/:claimChargeId", title: "理赔收付款", parent: "settlements-enterprise", permissions: permit("settlements:read"), component: SettlementFormPage },
    { id: "settlement-suggested-allocation", path: "/enterprises/:enterpriseId/settlements/handle/:action/:recordId/suggestion/:reconciliationId", title: "按原建议核销", parent: "settlements-enterprise", permissions: permit("settlements:read"), component: SettlementFormPage },
    { id: "settlement-approved-refund", path: "/enterprises/:enterpriseId/settlements/handle/:action/:recordId/payment/:movementId/approval/:refundApprovalId", title: "按原核准退款", parent: "settlements-enterprise", permissions: permit("settlements:read"), component: SettlementFormPage },
    { id: "settlement-statement-movement", path: "/enterprises/:enterpriseId/settlements/handle/:action/:recordId/statement/:statementId", title: "账单收付款", parent: "settlements-enterprise", permissions: permit("settlements:read"), component: SettlementFormPage },
    { id: "settlement-closeout", path: "/enterprises/:enterpriseId/financial-closeout", title: "结单报告", parent: "settlements-enterprise", permissions: permit("settlements:read"), component: SettlementCloseoutPage }
  ];
}
