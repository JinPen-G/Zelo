/** 官网订阅的真实HTTP消费者；仅本人client入口，复用公共寿命/动作/原操作恢复，不存令牌、不重试写入。 */
import { z } from "zod";
import { ClientError, type ClientAction, type ClientItem, type ClientLifetime, type ClientOperationReference, type ClientOperationResult,
  type ClientPageRequest, type ClientRoute, type ClientScope } from "@rental-os/platform-client-contracts";
import { ChangeReportSubscription, NewsSubscriptionControl, NewsSubscriptionView, parsePublishingReceipt, parseReportSubscriptionOriginalReceipt, parseReportSubscriptionPauseReceipt, parseReportSubscriptionControlPage,
  parseReportDeliveryPage, parseReportDeliveryQuery, PublishingReceiptLookup, ReportSubscriptionCatalog, ReportSubscriptionControl, ReportSubscriptionPage, ReportSubscriptionPreview,
  SaveNewsSubscription, SaveReportSubscription, parseReportSubscriptionCriteria, parseSaveReportSubscription, reportSubscriptionModeIssue, type ReportSubscription } from "./contracts";
export interface PublishingClientRequest {
  request(path: string, input: { method: "get" | "post"; query?: Record<string, unknown>; body?: unknown; retryAuthentication?: false }, lifetime: ClientLifetime): Promise<unknown>;
}
export const PUBLISHING_CLIENT_ROUTES = { reports: "message-report-subscriptions", report: "message-report-subscription", createReport: "message-report-subscription-create",
  reportControls: "message-report-subscription-controls", reportControl: "message-report-subscription-control", reportDeliveries: "message-report-subscription-deliveries", news: "message-news-subscription" } as const;
const text = (zh: string, en: string) => ({ "zh-CN": zh, "en-US": en });
const kinds = { overview: "综合报告", road: "公路报告", rail: "铁路报告", water: "水运报告", air: "航空报告", transfer: "中转报告" };
const periods = { daily: "每日", weekly: "每周", monthly: "每月" };
const ReportSelectionBasis = SaveReportSubscription.pick({ enterpriseId: true, kind: true, period: true }).extend({
  subscriptionId: z.string().uuid().optional(), expectedRevision: z.number().int().min(1).optional(), previewHash: z.string().regex(/^[a-f0-9]{64}$/).optional()
}).strict();
const ReportActionBasis = z.object({ id: z.string().uuid(), revision: z.number().int().min(1), previewHash: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const NewsActionBasis = z.object({ revision: z.number().int().min(0), stopOnly: z.boolean().default(false) }).strict();
function reportEditFilter(previous: ReportSubscription, kind: ReportSubscription["criteria"]["kind"]) {
  // 换成综合报告仍保留原方式范围；客户/线路/区域条件不因调整周期或类型丢失。
  const mode = kind === "overview" ? previous.criteria.filter.mode ?? (previous.criteria.kind === "overview" ? undefined : previous.criteria.kind) : kind;
  return { ...previous.criteria.filter, mode };
}
function reportFilterText(filter: ReportSubscription["criteria"]["filter"]) {
  const modes = { road: "公路", rail: "铁路", water: "水运", air: "航空", transfer: "中转" };
  return [filter.mode && `运输方式：${modes[filter.mode]}`, filter.customerId && `客户：${filter.customerId}`,
    filter.routeId && `线路：${filter.routeId}`, filter.region && `区域：${filter.region}`].filter(Boolean).join("；") || "全部获权范围";
}
const allowed: Record<string, string[]> = {
  [PUBLISHING_CLIENT_ROUTES.report]: ["confirm-report-subscription", "pause-report-subscription"],
  [PUBLISHING_CLIENT_ROUTES.reportControl]: ["pause-report-subscription"], [PUBLISHING_CLIENT_ROUTES.reportControls]: [],
  [PUBLISHING_CLIENT_ROUTES.reportDeliveries]: [],
  [PUBLISHING_CLIENT_ROUTES.createReport]: ["save-report-subscription"], [PUBLISHING_CLIENT_ROUTES.news]: ["save-news-subscription"], [PUBLISHING_CLIENT_ROUTES.reports]: []
};
type SubscriptionResultBasis = { enterpriseId: string | null; revision: number; state: "draft" | "active" | "paused" };
function current(scope: ClientScope, lifetime: ClientLifetime) { lifetime.assertCurrent(); if (scope.principal.audience !== "client") throw new ClientError("denied"); }
function knownRejection(error: unknown) {
  const response = (error as { response?: { status?: number; data?: { code?: string } } })?.response;
  return response?.status === 400 && response.data?.code === "input_invalid" || response?.status === 403 && response.data?.code === "denied"
    || response?.status === 404 && response.data?.code === "not_found" || response?.status === 409 && ["revision_conflict", "state_conflict"].includes(response.data?.code ?? "");
}
export function createPublishingClientPort(http: PublishingClientRequest) {
  const read = async (path: string, scope: ClientScope, lifetime: ClientLifetime, query?: Record<string, unknown>) => {
    current(scope, lifetime); const result = await http.request(`/my/messages/${path}`, { method: "get", query }, lifetime); current(scope, lifetime); return result;
  };
  const details = async (request: ClientPageRequest, scope: ClientScope, lifetime: ClientLifetime) => {
    const id = z.string().uuid().parse(request.params.id), value = ReportSubscriptionPreview.parse(await read(`report-subscriptions/${id}`, scope, lifetime));
    if (value.subscription.id !== id || value.subscription.tenantId !== scope.principal.tenantId || value.subscription.userId !== scope.principal.subjectId || value.subscription.audience !== "client") throw new ClientError("denied");
    return value;
  };
  const controlDetails = async (request: ClientPageRequest, scope: ClientScope, lifetime: ClientLifetime) => {
    const id = z.string().uuid().parse(request.params.id), value = ReportSubscriptionControl.parse(await read(`report-subscription-controls/${id}`, scope, lifetime));
    if (value.id !== id || value.tenantId !== scope.principal.tenantId || value.userId !== scope.principal.subjectId || value.audience !== "client") throw new ClientError("denied");
    return value;
  };
  const newsState = async (scope: ClientScope, lifetime: ClientLifetime) => {
    try { return { ...NewsSubscriptionView.parse(await read("news-subscription", scope, lifetime)), stopOnly: false as const }; }
    catch (error) {
      current(scope, lifetime); if (error instanceof ClientError && error.code === "stale") throw error;
      return { ...NewsSubscriptionControl.parse(await read("news-subscription-control", scope, lifetime)), stopOnly: true as const };
    }
  };
  const receipt = (input: unknown, reference: ClientOperationReference, scope: ClientScope, basis?: SubscriptionResultBasis): ClientOperationResult => {
    const value = parsePublishingReceipt(input), expected = reference.actionId === "save-news-subscription" ? "news.saved"
      : reference.actionId === "save-report-subscription" ? "report.saved" : reference.actionId === "confirm-report-subscription" ? "report.confirmed" : "report.paused";
    const result = value.communications, news = expected === "news.saved";
    if (value.operationId !== reference.operationKey || value.tenantId !== scope.principal.tenantId || value.communications.actorAudience !== "client"
      || result.action !== expected || reference.targetId !== "new-report-subscription" && result.id !== reference.targetId
      || result.kind !== (news ? "news_subscription" : "report_subscription")
      || (news ? result.id !== "news" || value.enterpriseId !== null || !["active", "paused"].includes(result.state)
        : !z.string().uuid().safeParse(result.id).success || value.enterpriseId === null || result.state !== (expected === "report.saved" ? "draft" : expected === "report.confirmed" ? "active" : "paused"))
      || basis && (value.enterpriseId !== basis.enterpriseId || result.revision !== basis.revision || result.state !== basis.state)) throw new ClientError("unavailable");
    return { status: "recorded", reference, message: "订阅操作已记录，请重新读取当前状态。" };
  };
  const readOriginal = async (reference: ClientOperationReference, scope: ClientScope, lifetime: ClientLifetime, basis?: SubscriptionResultBasis): Promise<ClientOperationResult> => {
    current(scope, lifetime);
    if (reference.coreId !== "multimodal" || !allowed[reference.routeId]?.includes(reference.actionId)) throw new ClientError("denied");
    const value = PublishingReceiptLookup.parse(await read(`publishing-operations/${z.string().uuid().parse(reference.operationKey)}`, scope, lifetime));
    return value.status === "recorded" ? receipt(value.receipt, reference, scope, basis) : { status: "unknown", reference };
  };
  const readReceipt: ClientAction["readReceipt"] = (reference, scope, lifetime) => readOriginal(reference, scope, lifetime);
  const prepare = (routeId: string, actionId: string,
    build: (request: ClientPageRequest, values: Readonly<Record<string, string>>, operationId: string, scope: ClientScope, lifetime: ClientLifetime) => Promise<{ path: string; body: unknown; targetId: string; result: SubscriptionResultBasis }>): ClientAction["prepare"] =>
    async (request, values, scope, lifetime) => {
      current(scope, lifetime); const operationId = crypto.randomUUID(), command = await build(request, values, operationId, scope, lifetime); current(scope, lifetime);
      const body = JSON.parse(JSON.stringify(command.body)), reference = Object.freeze({ coreId: "multimodal", routeId, actionId, operationKey: operationId, targetId: command.targetId });
      let dispatched = false;
      return { reference, execute: async active => {
        current(scope, active); if (dispatched) return readOriginal(reference, scope, active, command.result); dispatched = true;
        try { const value = await http.request(`/my/messages/${command.path}`, { method: "post", body, retryAuthentication: false }, active); current(scope, active); return receipt(value, reference, scope, command.result); }
        catch (error) { current(scope, active); return knownRejection(error) ? { status: "rejected", reference, message: "订阅未保存，请读取最新权限和版本后办理。" } : { status: "unknown", reference }; }
      } };
    };
  const reports: ClientRoute["load"] = async (_request, scope, lifetime) => {
    const value = ReportSubscriptionPage.parse(await read("report-subscriptions", scope, lifetime));
    if (value.rows.some(row => row.userId !== scope.principal.subjectId || row.tenantId !== scope.principal.tenantId || row.audience !== "client")) throw new ClientError("denied");
    return { title: "我的周期报告订阅", items: [{ id: "new", title: "新增报告订阅", destination: { routeId: PUBLISHING_CLIENT_ROUTES.createReport } },
      { id: "controls", title: "管理本人订阅", destination: { routeId: PUBLISHING_CLIENT_ROUTES.reportControls } },
      ...value.rows.map(row => ({ id: row.id, title: kinds[row.criteria.kind], detail: `${periods[row.criteria.period]} · ${row.criteria.timeZone}`, status: row.state === "active" ? "已启用" : row.state === "paused" ? "已暂停" : "待确认", destination: { routeId: PUBLISHING_CLIENT_ROUTES.report, params: { id: row.id } } }))], emptyText: "尚未订阅周期报告。" };
  };
  const report: ClientRoute["load"] = async (request, scope, lifetime) => {
    const value = await details(request, scope, lifetime), sub = value.subscription;
    const original = parseReportSubscriptionOriginalReceipt(sub, await read(`publishing-operations/${sub.operationId}`, scope, lifetime));
    const modeIssue = reportSubscriptionModeIssue(sub.criteria.kind, sub.criteria.filter.mode);
    return { title: "核对报告订阅", description: "报告和金额由原业务服务生成，收到站内消息后按当前权限打开。", items: [
      { id: "enterprise", title: "企业", detail: sub.criteria.enterpriseId }, { id: "report", title: kinds[sub.criteria.kind], detail: periods[sub.criteria.period] },
      { id: "window", title: "查询范围", detail: "上一完整期间；原计划时间作为数据截止；Asia/Shanghai" },
      { id: "filters", title: "筛选", detail: reportFilterText(modeIssue ? sub.criteria.filter : reportEditFilter(sub, sub.criteria.kind)) },
      ...(modeIssue ? [{ id: "criteria-issue", title: "订阅设置需要修正", detail: `${modeIssue}请调整原订阅后重新确认；原报告保留。` }] : []),
      { id: "state", title: "状态", detail: sub.state === "active" ? "已启用" : sub.state === "paused" ? "已暂停" : "待确认" },
      { id: "original-operation", title: "原操作", detail: sub.operationId },
      { id: "original-receipt", title: "原操作核对", status: original.status === "recorded" ? "已核对" : "待核对", detail: original.status === "recorded"
        ? `第 ${original.receipt.communications.revision} 版：${sub.state === "draft" ? "草稿保存已记录，尚未确认" : sub.state === "active" ? "订阅确认已记录" : "订阅暂停已记录"}。`
        : "尚未取得原收据，不表示未执行；请保留原操作号继续核对。" },
      { id: "report-deliveries", title: "查看已生成报告及原投递", destination: { routeId: PUBLISHING_CLIENT_ROUTES.reportDeliveries, params: { id: sub.id } } },
      { id: "edit", title: "调整报告订阅", destination: { routeId: PUBLISHING_CLIENT_ROUTES.createReport, params: { id: sub.id } } }
    ], emptyText: "暂无可读订阅。", actionBasis: JSON.stringify({ id: sub.id, revision: sub.revision, previewHash: value.previewHash }) };
  };
  const reportDeliveries: ClientRoute["load"] = async (request, scope, lifetime) => {
    const { subscription } = await details(request, scope, lifetime);
    const subscriptionRevision = request.params.subscriptionRevision === undefined ? subscription.revision : Number(request.params.subscriptionRevision);
    if (subscriptionRevision !== subscription.revision) throw new ClientError("unavailable");
    if (!request.params.from && !request.params.until) {
      const year = z.number().int().min(1).max(9998).parse(request.params.year === undefined
        ? Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Shanghai", year: "numeric" }).format(new Date())) : Number(request.params.year));
      const calendar = (selectedYear: number) => ({ routeId: PUBLISHING_CLIENT_ROUTES.reportDeliveries, params: { id: subscription.id, subscriptionRevision: String(subscriptionRevision), year: String(selectedYear) } });
      const items: ClientItem[] = [{ id: "subscription", title: "返回报告订阅", destination: { routeId: PUBLISHING_CLIENT_ROUTES.report, params: { id: subscription.id } } },
        ...Array.from({ length: 12 }, (_, month) => {
          const start = new Date(0); start.setUTCFullYear(year, month, 1); start.setUTCHours(0, 0, 0, 0);
          const end = new Date(start); end.setUTCMonth(month + 1);
          return { id: `month-${month + 1}`, title: `${year}年${month + 1}月`, destination: { routeId: PUBLISHING_CLIENT_ROUTES.reportDeliveries,
            params: { id: subscription.id, subscriptionRevision: String(subscriptionRevision), from: new Date(start.getTime() - 8 * 3_600_000).toISOString(),
              until: new Date(end.getTime() - 8 * 3_600_000 - 1).toISOString() } } };
        })];
      if (year > 1) items.push({ id: "previous-year", title: `选择${year - 1}年`, destination: calendar(year - 1) });
      if (year < 9998) items.push({ id: "next-year", title: `选择${year + 1}年`, destination: calendar(year + 1) });
      return { title: "选择报告截止月份", description: "按原报告的数据截止月份查看已生成报告及站内投递；报告实际期间仍沿原快照。选择月份不生成报告或重发消息。",
        items, emptyText: "请选择报告截止月份。" };
    }
    const query = parseReportDeliveryQuery({ subscriptionRevision,
      offset: request.params.offset === undefined ? 0 : Number(request.params.offset), limit: 10, from: request.params.from, until: request.params.until });
    const page = parseReportDeliveryPage(subscription, await read(`report-subscriptions/${subscription.id}/deliveries`, scope, lifetime, query), query);
    const destination = (offset: number) => ({ routeId: PUBLISHING_CLIENT_ROUTES.reportDeliveries, params: { id: subscription.id, subscriptionRevision: String(subscription.revision), offset: String(offset),
      ...(query.from ? { from: query.from } : {}), ...(query.until ? { until: query.until } : {}) } });
    const at = (value: string) => new Date(value).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });
    const items: ClientItem[] = [{ id: "subscription", title: "返回报告订阅", destination: { routeId: PUBLISHING_CLIENT_ROUTES.report, params: { id: subscription.id } } },
      { id: "calendar", title: "选择其他截止月份", destination: { routeId: PUBLISHING_CLIENT_ROUTES.reportDeliveries, params: { id: subscription.id, subscriptionRevision: String(subscriptionRevision) } } },
      { id: "total", title: "当前可读原投递", detail: `${page.total} 份；站内接收记录已写入。外部渠道未接入。` },
      ...page.rows.map(receipt => { const report = receipt.communications.report!; return { id: receipt.operationId, title: report.title, status: "站内接收已记录",
        detail: `${report.summary}\n报告期间：${at(report.query.from)} 至 ${at(report.query.until)}（结束时点不含）；截止：${at(report.query.cutoff)}。\n筛选：${reportFilterText(report.query.filter)}。\n原报告：${report.source.id} · 版本 ${report.source.revision}；原投递操作：${receipt.operationId}。` }; })];
    if (query.offset > 0) items.push({ id: "previous", title: "上一页原投递", destination: destination(Math.max(0, query.offset - query.limit)) });
    if (query.offset + query.limit < page.total) items.push({ id: "next", title: "下一页原投递", destination: destination(query.offset + query.limit) });
    return { title: "已生成报告与原投递", description: "报告期间、筛选和数据截止沿原快照；修改或暂停订阅不改旧报告。只读本次当前获权内容，不重新生成或投递。",
      items, emptyText: "当前筛选下没有可读的原周期报告投递。" };
  };
  const reportControls: ClientRoute["load"] = async (_request, scope, lifetime) => {
    const value = parseReportSubscriptionControlPage(await read("report-subscription-controls", scope, lifetime));
    if (value.rows.some(row => row.tenantId !== scope.principal.tenantId || row.userId !== scope.principal.subjectId || row.audience !== "client")) throw new ClientError("denied");
    return { title: "管理本人订阅", description: "查看和暂停本人已保存的订阅。报告读取、调整与重新启用按当前权限办理。",
      items: value.rows.map(row => ({ id: row.id, title: kinds[row.kind], detail: periods[row.period],
        status: row.state === "active" ? "已启用" : row.state === "paused" ? "已暂停" : "待确认",
        destination: { routeId: PUBLISHING_CLIENT_ROUTES.reportControl, params: { id: row.id } } })), emptyText: "尚无本人报告订阅设置。" };
  };
  const reportControl: ClientRoute["load"] = async (request, scope, lifetime) => {
    const value = await controlDetails(request, scope, lifetime), items: ClientItem[] = [
      { id: "enterprise", title: "原订阅企业", detail: value.enterpriseId }, { id: "report", title: kinds[value.kind], detail: periods[value.period] },
      { id: "state", title: "订阅状态", detail: value.state === "active" ? "已启用" : value.state === "paused" ? "已暂停" : "待确认" },
      { id: "original-operation", title: "原订阅操作", detail: value.operationId },
      { id: "rule", title: "周期计划关联", detail: value.hasRule ? "原订阅保留周期计划关联；实际运行状态须核对原作业。" : "该订阅尚无周期计划关联。" },
      { id: "report-details", title: "查看获权报告范围", destination: { routeId: PUBLISHING_CLIENT_ROUTES.report, params: { id: value.id } } }
    ];
    if (value.state === "paused") {
      const original = parseReportSubscriptionPauseReceipt(value, await read(`publishing-operations/${value.operationId}`, scope, lifetime));
      items.push({ id: "pause-receipt", title: "原暂停核对", status: original.status === "recorded" ? "已核对" : "待核对",
        detail: original.status === "recorded" ? `第 ${original.receipt.communications.revision} 版暂停已记录。`
          : "尚未取得原暂停收据，不表示未执行；请保留原操作号继续核对。" });
    }
    return { title: "本人订阅设置", description: "暂停后停止新增周期任务，原报告和消息仍保留；打开报告需要当前读取权限。", items,
      emptyText: "暂无本人订阅设置。", actionBasis: value.state === "active" && value.hasRule
        ? JSON.stringify({ id: value.id, revision: value.revision, previewHash: value.previewHash }) : undefined };
  };
  const createReport: ClientRoute["load"] = async (request, scope, lifetime) => {
    const previous = request.params.id ? await details(request, scope, lifetime) : undefined;
    const catalog = ReportSubscriptionCatalog.parse(await read("report-subscription-catalog", scope, lifetime));
    const enterpriseId = previous?.subscription.criteria.enterpriseId ?? request.params.enterpriseId;
    if (previous && request.params.enterpriseId && request.params.enterpriseId !== enterpriseId) throw new ClientError("denied");
    const selected = catalog.enterprises.find(row => row.enterpriseId === enterpriseId);
    const to = (params: Record<string, string>) => ({ routeId: PUBLISHING_CLIENT_ROUTES.createReport, params: { ...(previous ? { id: previous.subscription.id } : {}), ...params } });
    const base = { title: previous ? "调整周期订阅" : "订阅周期报告", emptyText: "当前没有可订阅的报告范围。" };
    if (!enterpriseId) return { ...base, description: "先选择当前获权企业。", items: catalog.enterprises.map(row => ({
      id: row.enterpriseId, title: row.label, destination: to({ enterpriseId: row.enterpriseId }) })) };
    if (!selected) throw new ClientError("denied");
    if (!request.params.kind) return { ...base, description: `${selected.label}：选择报告类型。`, items: selected.kinds.map(kind => ({
      id: kind, title: kinds[kind], destination: to({ enterpriseId: selected.enterpriseId, kind }) })) };
    const kind = SaveReportSubscription.shape.kind.parse(request.params.kind);
    if (!selected.kinds.includes(kind)) throw new ClientError("denied");
    if (!request.params.period) return { ...base, description: `${selected.label} · ${kinds[kind]}：选择周期。`, items: Object.entries(periods).map(([period, title]) => ({
      id: period, title, destination: to({ enterpriseId: selected.enterpriseId, kind, period }) })) };
    const period = SaveReportSubscription.shape.period.parse(request.params.period);
    return { ...base, description: previous?.subscription.state === "active" ? "保存将暂停当前订阅，再核对并确认新范围。" : "保存后再核对并确认启用。",
      items: [{ id: "selection", title: selected.label, detail: `${kinds[kind]} · ${periods[period]} · 本人站内消息` },
        { id: "query", title: "报告范围", detail: "上一完整期间；使用原计划时间作为数据截止。" },
        ...(previous ? [{ id: "filters", title: "查询筛选", detail: reportFilterText(reportEditFilter(previous.subscription, kind)) }] : [])],
      actionBasis: JSON.stringify({ enterpriseId: selected.enterpriseId, kind, period, ...(previous ? {
        subscriptionId: previous.subscription.id, expectedRevision: previous.subscription.revision, previewHash: previous.previewHash } : {}) }) };
  };
  const news: ClientRoute["load"] = async (_request, scope, lifetime) => {
    const value = await newsState(scope, lifetime);
    if (value.stopOnly) return { title: "本人新闻订阅设置", description: "分类目录当前不可读，仅可停用原订阅并保留既有分类。重新订阅需刷新后读取当前分类。", items: [
      { id: "state", title: value.subscription?.enabled ? "原新闻订阅已启用" : "原新闻订阅未启用", detail: "设置不表示消息已投递；外部渠道未接入。" },
      { id: "scope", title: "原分类选择", detail: value.subscription?.categoryIds ? `保留原 ${value.subscription.categoryIds.length} 项分类选择。` : value.subscription ? "原设置为全部分类。" : "尚无原订阅设置。" }
    ], emptyText: "尚无原新闻订阅。", actionBasis: JSON.stringify({ revision: value.subscription?.revision ?? 0, stopOnly: true }) };
    const items: ClientItem[] = [{ id: "state", title: value.subscription?.enabled ? "已订阅新闻" : "未订阅新闻", detail: "站内消息；短信、邮件及App推送未接入。" },
      ...value.categories.map(row => ({ id: row.id, title: row.label, status: value.subscription?.enabled && (value.subscription.categoryIds === null || value.subscription.categoryIds.includes(row.id)) ? "已选择" : "未选择" }))];
    return { title: "新闻分类订阅", description: "订阅时填写分类名称或全部；停用时保留原分类，无需填写。", items,
      emptyText: "暂无可订阅分类。", actionBasis: JSON.stringify({ revision: value.subscription?.revision ?? 0, stopOnly: false }) };
  };
  const changeReport = (action: "confirm" | "pause") => prepare(PUBLISHING_CLIENT_ROUTES.report, `${action}-report-subscription`, async (request, _values, operationId, scope, lifetime) => {
    const basis = ReportActionBasis.parse(JSON.parse(request.actionBasis ?? "null"));
    const value = await details(request, scope, lifetime);
    if (basis.id !== value.subscription.id || basis.revision !== value.subscription.revision || basis.previewHash !== value.previewHash) throw new ClientError("unavailable");
    if (action === "confirm") parseReportSubscriptionCriteria(value.subscription.criteria);
    return { path: `report-subscriptions/${basis.id}/actions`, targetId: basis.id,
      result: { enterpriseId: value.subscription.criteria.enterpriseId, revision: basis.revision + 1, state: action === "confirm" ? "active" : "paused" },
      body: ChangeReportSubscription.parse({ operationId, expectedRevision: basis.revision, previewHash: basis.previewHash, action }) };
  });
  return { reports, report, reportControls, reportControl, reportDeliveries, createReport, news, readReceipt,
    prepareConfirmReport: changeReport("confirm"), preparePauseReport: changeReport("pause"),
    preparePauseReportControl: prepare(PUBLISHING_CLIENT_ROUTES.reportControl, "pause-report-subscription", async (request, _values, operationId, scope, lifetime) => {
      const basis = ReportActionBasis.parse(JSON.parse(request.actionBasis ?? "null")), value = await controlDetails(request, scope, lifetime);
      if (basis.id !== value.id || basis.revision !== value.revision || basis.previewHash !== value.previewHash || value.state !== "active" || !value.hasRule)
        throw new ClientError("unavailable");
      return { path: `report-subscriptions/${value.id}/actions`, targetId: value.id,
        result: { enterpriseId: value.enterpriseId, revision: value.revision + 1, state: "paused" },
        body: ChangeReportSubscription.parse({ operationId, expectedRevision: value.revision, previewHash: value.previewHash, action: "pause" }) };
    }),
    prepareSaveReport: prepare(PUBLISHING_CLIENT_ROUTES.createReport, "save-report-subscription", async (request, _values, operationId, scope, lifetime) => {
      const previous = request.params.id ? await details(request, scope, lifetime) : undefined;
      const catalog = ReportSubscriptionCatalog.parse(await read("report-subscription-catalog", scope, lifetime));
      const basis = ReportSelectionBasis.parse(JSON.parse(request.actionBasis ?? "null"));
      if (basis.enterpriseId !== (previous?.subscription.criteria.enterpriseId ?? request.params.enterpriseId) || basis.kind !== request.params.kind || basis.period !== request.params.period
        || previous && request.params.enterpriseId && request.params.enterpriseId !== previous.subscription.criteria.enterpriseId) throw new ClientError("unavailable");
      if (previous ? basis.subscriptionId !== previous.subscription.id || basis.expectedRevision !== previous.subscription.revision || basis.previewHash !== previous.previewHash
        || basis.enterpriseId !== previous.subscription.criteria.enterpriseId : basis.subscriptionId !== undefined || basis.expectedRevision !== undefined || basis.previewHash !== undefined)
        throw new ClientError("unavailable");
      const body = parseSaveReportSubscription({ operationId, expectedRevision: previous?.subscription.revision ?? 0, subscriptionId: previous?.subscription.id,
        enterpriseId: basis.enterpriseId, kind: basis.kind, period: basis.period,
        timeZone: "Asia/Shanghai", templateId: "multimodal.previous-period.v1", channel: "in_app", filter: previous ? reportEditFilter(previous.subscription, basis.kind) : {} });
      if (!catalog.enterprises.some(row => row.enterpriseId === body.enterpriseId && row.kinds.includes(body.kind))) throw new ClientError("denied");
      return { path: "report-subscription-drafts", body, targetId: previous?.subscription.id ?? "new-report-subscription",
        result: { enterpriseId: body.enterpriseId, revision: body.expectedRevision + 1, state: "draft" } };
    }),
    prepareSaveNews: prepare(PUBLISHING_CLIENT_ROUTES.news, "save-news-subscription", async (request, values, operationId, scope, lifetime) => {
      const basis = NewsActionBasis.parse(JSON.parse(request.actionBasis ?? "null"));
      const enabled = z.enum(["订阅", "停用"]).parse(values.enabled) === "订阅";
      if (basis.stopOnly && enabled) throw new ClientError("unavailable");
      const currentValue = enabled ? { ...NewsSubscriptionView.parse(await read("news-subscription", scope, lifetime)), stopOnly: false as const } : await newsState(scope, lifetime);
      if ((currentValue.subscription?.revision ?? 0) !== basis.revision || currentValue.stopOnly && !currentValue.subscription?.enabled) throw new ClientError("unavailable");
      let categoryIds = currentValue.subscription?.categoryIds ?? null;
      if (enabled) {
        if (currentValue.stopOnly) throw new ClientError("unavailable");
        const names = values.categoryIds?.trim() === "全部" ? null : (values.categoryIds ?? "").split(/[,，]+/u).map(value => value.trim()).filter(Boolean);
        if (names?.length === 0) throw new ClientError("unavailable");
        categoryIds = names === null ? null : [...new Set(names.map(name => {
          const matching = currentValue.categories.filter(row => row.label === name);
          if (matching.length !== 1) throw new ClientError("unavailable"); return matching[0].id;
        }))];
      }
      // 关闭订阅不依赖旧分类仍可选；保存原选择，避免空输入把有限分类扩大成全部。
      const body = SaveNewsSubscription.parse({ operationId, expectedRevision: basis.revision, enabled, categoryIds });
      return { path: "news-subscription", body, targetId: "news", result: { enterpriseId: null, revision: body.expectedRevision + 1, state: enabled ? "active" : "paused" } };
    })
  };
}
export function publishingClientRoutes(port: ReturnType<typeof createPublishingClientPort>): ClientRoute[] {
  const field = (name: string, label: string, required = true) => ({ name, label: text(label, label), kind: "text" as const, required, maxLength: name === "categoryIds" ? 1200 : 191 });
  return [
    { id: PUBLISHING_CLIENT_ROUTES.reports, label: text("周期报告订阅", "Report subscriptions"), navigation: true, load: port.reports },
    { id: PUBLISHING_CLIENT_ROUTES.report, label: text("报告订阅详情", "Report subscription"), load: port.report, actions: [
      { id: "confirm-report-subscription", label: text("确认订阅", "Confirm subscription"), prepare: port.prepareConfirmReport, readReceipt: port.readReceipt },
      { id: "pause-report-subscription", label: text("暂停订阅", "Pause subscription"), prepare: port.preparePauseReport, readReceipt: port.readReceipt }] },
    { id: PUBLISHING_CLIENT_ROUTES.reportDeliveries, label: text("已生成报告与原投递", "Generated reports and original deliveries"), load: port.reportDeliveries },
    { id: PUBLISHING_CLIENT_ROUTES.reportControls, label: text("管理本人订阅", "Manage my subscriptions"), navigation: true, load: port.reportControls },
    { id: PUBLISHING_CLIENT_ROUTES.reportControl, label: text("本人订阅设置", "My subscription settings"), load: port.reportControl, actions: [
      { id: "pause-report-subscription", label: text("暂停订阅", "Pause subscription"), prepare: port.preparePauseReportControl, readReceipt: port.readReceipt }] },
    { id: PUBLISHING_CLIENT_ROUTES.createReport, label: text("设置报告订阅", "Configure report subscription"), load: port.createReport, actions: [
      { id: "save-report-subscription", label: text("保存所选订阅", "Save selected subscription"), prepare: port.prepareSaveReport, readReceipt: port.readReceipt }] },
    { id: PUBLISHING_CLIENT_ROUTES.news, label: text("新闻订阅", "News subscriptions"), navigation: true, load: port.news, actions: [
      { id: "save-news-subscription", label: text("保存新闻订阅", "Save news subscription"), fields: [field("enabled", "订阅或停用"), field("categoryIds", "订阅分类（逗号分隔或填全部，停用可留空）", false)], prepare: port.prepareSaveNews, readReceipt: port.readReceipt }] }
  ];
}
