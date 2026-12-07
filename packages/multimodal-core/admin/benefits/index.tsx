/** 权益模块公共页面贡献：规则、券、积分和建议奖励集中查询；只展示原服务保存结果。 */
import { useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import { Alert, Button, CoreList, CorePage, DataTableText, Input, ListSection, QueryState, Table, UnsavedChangesGuard,
  useCoreRequest, useCoreSession, type CoreAdminPageAction } from "@rental-os/platform-admin/core";
import { DataTableMoney, RecordDetailLayout, RecordDetailStack, RecordFacts, Tabs } from "@rental-os/platform-admin/ui";
import { EnterprisePage, type Enterprise } from "@rental-os/multimodal-core/contracts";
import { BenefitReservationViewSchema, BenefitRulePage, BenefitRuleSchema, CouponIssuePage, PointsLedgerPage, SuggestionRewardPage,
  type BenefitRule, type CouponIssue, type PointsLedger, type SuggestionReward } from "../../src/benefits/contracts";
import { useEnterpriseOperation } from "../operations";
import { BenefitsActionDialog, actionPermission, type BenefitsAction } from "./actions";
import { BenefitsRuleEditor } from "./editor";
import { at, benefitKinds, benefitPath, BenefitsStatus, destination, options, permit, useBenefitsNavigation } from "./shared";
type Entry = BenefitRule | CouponIssue | PointsLedger | SuggestionReward;
const tabLabels = { rules: "权益规则", coupons: "已发优惠券", "points-ledger": "积分流水", rewards: "建议奖励" };
const ledgerLabels = { earn: "获得", exchange: "兑换使用", expire: "到期", revoke: "撤回" };
function BenefitsHome() {
  const { request, queryKey } = useCoreRequest(), { navigate } = useBenefitsNavigation();
  const [offset, setOffset] = useState(0), [limit, setLimit] = useState(20), [search, setSearch] = useState("");
  const key = [...queryKey, "benefits-enterprises", offset, limit, search];
  const query = useQuery({ queryKey: key, queryFn: async ({ signal }) => EnterprisePage.parse(await request("/enterprise-pages", { params: { offset, limit, search }, signal })) });
  return <CorePage><CoreList<Enterprise> query={query} queryKey={key} rowKey="id" pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }}
    controls={<Input value={search} allowClear placeholder="企业名称或信用代码" aria-label="搜索企业" onChange={event => { setSearch(event.target.value); setOffset(0); }} />}
    columns={[{ title: "企业", key: "name", render: (_, row) => <DataTableText primary={row.legalName} secondary={row.creditCode} /> },
      { title: "操作", key: "actions", render: (_, row) => <Button onClick={() => navigate("benefits-enterprise", { enterpriseId: row.id })}>券与积分</Button> }]} /></CorePage>;
}
function BenefitsWorkspace() {
  const { params } = useBenefitsNavigation(), { queryKey } = useCoreRequest();
  return <BenefitsWorkspaceView key={JSON.stringify([queryKey, params])} />;
}
function BenefitsWorkspaceView() {
  const { params, navigate, can } = useBenefitsNavigation(), { enterpriseId } = params, { request, queryKey } = useCoreRequest(), session = useCoreSession();
  const [tab, setTab] = useState<keyof typeof tabLabels>("rules"), [offset, setOffset] = useState(0), [limit, setLimit] = useState(20), [search, setSearch] = useState("");
  const [action, setAction] = useState<BenefitsAction>(), operation = useEnterpriseOperation(enterpriseId), blocked = Boolean(action) || operation.busy || operation.unknown || !operation.ready;
  const key = [...queryKey, "benefits-workspace", enterpriseId, tab, offset, limit, search];
  const query = useQuery<{ rows: Entry[]; total: number }>({ queryKey: key, queryFn: async ({ signal }) => {
    const result = await request(benefitPath(enterpriseId, tab), { params: { offset, limit, ...(tab === "rules" || tab === "coupons" ? { search } : {}) }, signal });
    const page = tab === "rules" ? BenefitRulePage.parse(result) : tab === "coupons" ? CouponIssuePage.parse(result) : tab === "points-ledger" ? PointsLedgerPage.parse(result) : SuggestionRewardPage.parse(result);
    if (page.rows.some(row => row.tenantId !== session.data?.tenantId || row.enterpriseId !== enterpriseId))
      throw new Error("返回的权益资料与当前企业不一致，请重新读取");
    return page;
  } });
  const ready = query.isSuccess && !query.isPlaceholderData && query.fetchStatus === "idle";
  const open = (value: BenefitsAction) => { operation.prepareNext(); setAction(value); };
  const actions: CoreAdminPageAction<unknown>[] = [{ id: "back", kind: "navigate", label: "选择企业", slot: "navigation", to: destination("benefits") }];
  if (tab === "rules") for (const kind of ["coupon", "points"] as const) actions.push({ id: `new-${kind}`, kind: "navigate", label: `新建${benefitKinds[kind]}`, permissions: permit("benefits:manage"),
    disabled: blocked, to: destination("benefits-rule-edit", { enterpriseId, recordId: "new", kind, baseId: "none" }) });
  if (tab === "coupons" || tab === "rewards") actions.push({ id: "issue", kind: "open", label: tab === "coupons" ? "发放企业券" : "发放建议奖励", emphasis: "primary",
    permissions: permit(tab === "coupons" ? "benefits:issue" : "benefits:reward"), disabled: blocked, open: () => open({ kind: tab === "coupons" ? "issue" : "award" }) });
  actions.push({ id: "expire", kind: "open", label: "处理到期权益", slot: "tools", permissions: permit("benefits:manage"), disabled: blocked, open: () => open({ kind: "expire" }) });
  if (operation.unknown && !action) actions.push({ id: "reconcile", kind: "command", label: "核对原提交", intent: "review", execute: operation.reconcile });
  return <CorePage actions={actions} view={<Tabs activeKey={tab} items={options(tabLabels).map(value => ({ key: value.value, label: value.label }))}
    onChange={value => { setTab(value as keyof typeof tabLabels); setOffset(0); setSearch(""); }} />}>
    {operation.unknown && !action && <><UnsavedChangesGuard dirty busy={operation.busy} /><Alert type="warning" title="有一笔权益提交待核对" description={`原操作号 ${operation.operationId}`} /></>}
    {query.fetchStatus === "paused" && <Alert type="info" title="权益资料读取已暂停" description="恢复连接后请重新读取当前资料。" />}
    <CoreList<Entry> query={{ ...query, data: ready ? query.data : undefined, isPending: query.isPending || query.isPlaceholderData }} queryKey={key} rowKey="id" pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }}
      controls={tab === "rules" || tab === "coupons" ? <Input value={search} allowClear aria-label="搜索权益资料" placeholder={tab === "rules" ? "规则名称或编码" : "发行规则编码"} onChange={event => { setSearch(event.target.value); setOffset(0); }} /> : undefined}
      columns={[
        { title: "权益或来源", key: "name", render: (_, row) => "code" in row ? <DataTableText primary={row.name} secondary={`${row.code} · v${row.version}`} />
          : "rule" in row ? <DataTableText primary={row.rule.name} secondary={`${row.customerId}${row.source === "exchange" ? row.pointsExchange ? ` · 原兑换 ${row.pointsExchange.pointsSpent} 积分，积分规则 v${row.pointsExchange.ruleVersion}` : " · 原兑换扣分依据待核" : ""}`} /> : "assetId" in row ? <DataTableText primary={benefitKinds[row.kind]} secondary={`建议 ${row.suggestionId}`} />
          : <DataTableText primary={ledgerLabels[row.kind]} secondary={row.userId} /> },
        { title: "金额或积分", key: "amount", render: (_, row) => "code" in row ? row.kind === "coupon" ? <DataTableMoney formatted={`CNY ${row.discount.kind === "fixed" ? row.discount.amount : row.discount.maximumAmount}`} /> : `${row.suggestionPoints} 积分/建议`
          : "budgetAmount" in row ? <DataTableMoney formatted={`CNY ${row.budgetAmount}`} /> : "recoverableAmount" in row ? row.kind === "points" ? `${row.recoverablePoints} 积分待追回` : <DataTableMoney formatted={`待追回 CNY ${row.recoverableAmount}`} /> : `${row.points} 积分` },
        { title: "状态", key: "state", render: (_, row) => "state" in row ? <BenefitsStatus state={row.state} /> : `记账后可用 ${row.availableAfter} 积分` },
        { title: "登记时间", dataIndex: "createdAt", render: value => at(value) },
        { title: "操作", key: "actions", render: (_, row) => "code" in row ? <Button onClick={() => navigate("benefits-rule-detail", { enterpriseId, recordId: row.id })}>查看规则</Button>
          : "budgetAmount" in row ? <>{row.reservationId && <Button onClick={() => navigate("benefits-reservation", { enterpriseId, recordId: row.reservationId! })}>原行分摊</Button>}
            {row.state === "available" && <Button disabled={blocked || !can("benefits:issue")} onClick={() => open({ kind: "coupon", value: row })}>撤回未用券</Button>}</>
          : "assetId" in row && row.state === "awarded" ? <Button disabled={blocked || !can("benefits:reward")} onClick={() => open({ kind: "reward", value: row })}>撤回奖励</Button> : null }
      ]} />
    {action && <BenefitsActionDialog enterpriseId={enterpriseId} action={action} operation={operation} onClosed={() => { setAction(undefined); void query.refetch(); }} />}
  </CorePage>;
}
function BenefitsRuleDetail() {
  const { params } = useBenefitsNavigation(), { queryKey } = useCoreRequest();
  return <BenefitsRuleDetailView key={JSON.stringify([queryKey, params])} />;
}
function BenefitsRuleDetailView() {
  const { params, navigate } = useBenefitsNavigation(), { enterpriseId, recordId } = params, { request, queryKey } = useCoreRequest(), session = useCoreSession();
  const [action, setAction] = useState<BenefitsAction>(), operation = useEnterpriseOperation(enterpriseId);
  const query = useQuery({ queryKey: [...queryKey, "benefits-rule-detail", enterpriseId, recordId], queryFn: async ({ signal }) => {
    const value = BenefitRuleSchema.parse(await request(benefitPath(enterpriseId, `rules/${recordId}`), { signal }));
    if (value.tenantId !== session.data?.tenantId || value.enterpriseId !== enterpriseId || value.id !== recordId)
      throw new Error("返回的权益规则与当前企业或记录不一致，请重新读取");
    return value;
  } });
  const value = query.isSuccess && !query.isPlaceholderData && query.fetchStatus === "idle" ? query.data : undefined,
    blocked = Boolean(action) || !value || operation.busy || operation.unknown || !operation.ready;
  const actions: CoreAdminPageAction<unknown>[] = [{ id: "back", kind: "navigate", label: "返回权益", slot: "navigation", to: destination("benefits-enterprise", { enterpriseId }) }];
  if (value) {
    actions.push({ id: "edit", kind: "navigate", label: value.state === "draft" ? "编辑草稿" : "建立后继规则", permissions: permit("benefits:manage"), disabled: blocked,
      to: destination("benefits-rule-edit", { enterpriseId, recordId: value.state === "draft" ? value.id : "new", kind: value.kind, baseId: value.state === "draft" ? "none" : value.id }) });
    if (value.state !== "retired") actions.push({ id: "decision", kind: "open", label: value.state === "draft" ? "发布审核" : "停止新发行", permissions: permit("benefits:publish"), disabled: blocked,
      open: () => { operation.prepareNext(); setAction({ kind: "rule", value }); } });
  }
  if (operation.unknown && !action) actions.push({ id: "reconcile", kind: "command", label: "核对原提交", intent: "review", execute: operation.reconcile });
  return <RecordDetailLayout title={value?.name ?? "权益规则"} onBack={() => navigate("benefits-enterprise", { enterpriseId })}
    header={<CorePage actions={actions}>{null}</CorePage>} status={value && <BenefitsStatus state={value.state} />}>
    {operation.unknown && !action && <><UnsavedChangesGuard dirty busy={operation.busy} /><Alert type="warning" title="提交结果待核对" description={`原操作号 ${operation.operationId}`} /></>}
    {query.fetchStatus === "paused" && <Alert type="info" title="权益资料读取已暂停" description="恢复连接后请重新读取当前资料。" />}
    <QueryState transitionKey={JSON.stringify([queryKey, params, query.fetchStatus, query.isPlaceholderData])} loading={query.isPending || query.isFetching || query.isPlaceholderData} error={query.error} onRetry={() => query.refetch({ throwOnError: true })}>{value && <RecordDetailStack>
      <ListSection title="版本及依据"><RecordFacts items={[{ key: "code", label: "编码", value: value.code }, { key: "version", label: "业务版本", value: value.version },
        { key: "revision", label: "资料修订", value: value.revision }, { key: "period", label: "有效期间", value: `${at(value.validFrom)} 至 ${at(value.validUntil)}`, wide: true },
        { key: "evidence", label: "规则依据", value: value.evidence, wide: true }, { key: "published", label: "发布", value: value.publishedAt ? at(value.publishedAt) : "尚未发布" }]} /></ListSection>
      {value.kind === "coupon" ? <ListSection title="优惠、预算与范围"><RecordFacts items={[
        { key: "discount", label: "单券优惠", value: value.discount.kind === "fixed" ? `定额 ${value.discount.amount} 元` : `减免比例 ${value.discount.rate}，每券上限 ${value.discount.maximumAmount} 元` },
        { key: "threshold", label: "适用费用含税门槛", value: `${value.minimumEligibleGross} 元` }, { key: "budget", label: "同规则发行预算", value: `${value.maximumBudget} 元` },
        { key: "count", label: "累计发行／每客限领", value: `${value.maximumIssues}／${value.perCustomerLimit}` },
        { key: "stacking", label: "叠加", value: value.stacking === "exclusive" ? "不能叠加" : "允许可叠加券" },
        { key: "cancel", label: "取消返还", value: value.cancellationReturn === "full_unconsumed" ? "全部未消费且一次全额取消，可在原有效期内返券" : value.cancellationReturn === "never" ? "不返券" : "未约定，不自动返券", wide: true },
        { key: "claim", label: "客户自助领取", value: value.claimable ? "已授权开放，仍核预算和限领" : "不开放" },
        { key: "customers", label: "客户范围", value: value.customerIds.length ? value.customerIds.join("、") : "本企业获权客户", wide: true },
        { key: "routes", label: "线路范围", value: value.routeIds.length ? value.routeIds.join("、") : "不限本企业线路", wide: true },
        { key: "charges", label: "收费项范围", value: value.chargeDefinitionIds.length ? value.chargeDefinitionIds.join("、") : "本企业允许的销售费", wide: true }
      ]} /></ListSection> : <ListSection title="积分奖励与兑换"><RecordFacts items={[
        { key: "points", label: "建议奖励", value: `${value.suggestionPoints} 积分` }, { key: "budget", label: "累计积分预算", value: value.maximumAwardPoints },
        { key: "expiry", label: "积分有效期", value: value.expiryDays === null ? "无固定到期" : `获得后 ${value.expiryDays} 天` }
      ]} /><Table rowKey="couponRuleId" dataSource={value.exchanges} pagination={false} columns={[{ title: "兑换券规则", dataIndex: "couponRuleId" }, { title: "所需积分", dataIndex: "requiredPoints" }]} /></ListSection>}
    </RecordDetailStack>}</QueryState>
    {action && <BenefitsActionDialog enterpriseId={enterpriseId} action={action} operation={operation} onClosed={() => { setAction(undefined); void query.refetch(); }} />}
  </RecordDetailLayout>;
}
function BenefitsReservationDetail() {
  const { params } = useBenefitsNavigation(), { queryKey } = useCoreRequest();
  return <BenefitsReservationDetailView key={JSON.stringify([queryKey, params])} />;
}
function BenefitsReservationDetailView() {
  const { params, navigate } = useBenefitsNavigation(), { enterpriseId, recordId } = params, { request, queryKey } = useCoreRequest(), session = useCoreSession();
  const query = useQuery({ queryKey: [...queryKey, "benefits-reservation", enterpriseId, recordId], queryFn: async ({ signal }) => {
    const value = BenefitReservationViewSchema.parse(await request(benefitPath(enterpriseId, `reservations/${recordId}`), { signal })), { reservation } = value;
    if (reservation.tenantId !== session.data?.tenantId || reservation.enterpriseId !== enterpriseId || reservation.id !== recordId
      || value.returns.some(row => row.tenantId !== reservation.tenantId || row.enterpriseId !== enterpriseId || row.reservationId !== recordId || row.orderId !== reservation.orderId))
      throw new Error("返回的权益分摊或返还记录与当前来源不一致，请重新读取");
    return value;
  } });
  const value = query.isSuccess && !query.isPlaceholderData && query.fetchStatus === "idle" ? query.data : undefined;
  return <RecordDetailLayout title="原报价权益分摊" onBack={() => navigate("benefits-enterprise", { enterpriseId })}>
    {query.fetchStatus === "paused" && <Alert type="info" title="权益资料读取已暂停" description="恢复连接后请重新读取当前资料。" />}
    <QueryState transitionKey={JSON.stringify([queryKey, params, query.fetchStatus, query.isPlaceholderData])} loading={query.isPending || query.isFetching || query.isPlaceholderData} error={query.error} onRetry={() => query.refetch({ throwOnError: true })}>{value && <RecordDetailStack>
      <ListSection title="原成交依据"><RecordFacts items={[{ key: "quote", label: "原报价", value: value.reservation.quoteId }, { key: "revision", label: "报价修订", value: value.reservation.quoteRevision },
        { key: "state", label: "权益状态", value: value.reservation.state === "reserved" ? "报价占用中" : value.reservation.state === "consumed" ? "已转订单" : "未成交释放" },
        { key: "order", label: "关联订单或服务", value: value.reservation.orderId ?? "尚未成交" }, { key: "expiry", label: "原占用截止", value: at(value.reservation.validUntil) },
        { key: "discount", label: "原优惠合计", value: <DataTableMoney formatted={`CNY ${value.reservation.snapshot.discountGross}`} /> }]} /></ListSection>
      <ListSection title="原费用行分摊"><Table rowKey="lineId" dataSource={value.reservation.snapshot.lines} pagination={false} columns={[
        { title: "原费用行", dataIndex: "lineId" }, { title: "原含税额", key: "original", render: (_, row) => <DataTableMoney formatted={`CNY ${row.original.gross}`} /> },
        { title: "本行优惠", key: "discount", render: (_, row) => <DataTableMoney formatted={`CNY ${row.discountGross}`} /> },
        { title: "折后未税／税额／含税", key: "after", render: (_, row) => `${row.discounted.net}／${row.discounted.tax}／${row.discounted.gross}` }
      ]} /></ListSection>
      <ListSection title="取消及减量记录"><Table rowKey="id" dataSource={value.returns} pagination={false} columns={[
        { title: "原确认来源", dataIndex: "sourceId" }, { title: "逐行处理", key: "lines", render: (_, row) => row.lines.map(line => `${line.lineId}：取消 ${line.cancelledGross}，去除原优惠 ${line.removedDiscountGross}，退款基数 ${line.refundBaseGross}`).join("；") },
        { title: "返券", key: "restored", render: (_, row) => row.restoredCouponIds.length ? `${row.restoredCouponIds.length}张按原规则返还` : "未重发券" },
        { title: "依据", dataIndex: "evidence" }
      ]} /></ListSection>
      <Alert type="info" title="退款基数不代表资金已退" description="实际应收应付、退款占用和资金确认仍由原结算业务办理。" />
    </RecordDetailStack>}</QueryState>
  </RecordDetailLayout>;
}
export function benefitsPages(): CoreAdminContribution<ComponentType>["pages"] {
  return [
    { id: "benefits", path: "/benefits", title: "企业券与积分", parent: "directory", menu: { order: 4 }, permissions: permit("benefits:read"), component: BenefitsHome },
    { id: "benefits-enterprise", path: "/enterprises/:enterpriseId/benefits", title: "企业权益", parent: "benefits", permissions: permit("benefits:read"), component: BenefitsWorkspace },
    { id: "benefits-rule-detail", path: "/enterprises/:enterpriseId/benefits/rules/:recordId", title: "权益规则详情", parent: "benefits-enterprise", permissions: permit("benefits:read"), component: BenefitsRuleDetail },
    { id: "benefits-rule-edit", path: "/enterprises/:enterpriseId/benefits/rules/:recordId/edit/:kind/:baseId", title: "编辑权益规则", parent: "benefits-enterprise", permissions: permit("benefits:read"), component: BenefitsRuleEditor },
    { id: "benefits-reservation", path: "/enterprises/:enterpriseId/benefits/reservations/:recordId", title: "原权益分摊", parent: "benefits-enterprise", permissions: permit("benefits:read"), component: BenefitsReservationDetail }
  ];
}
